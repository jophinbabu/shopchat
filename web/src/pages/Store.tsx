import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, money, type Menu, type MenuItem, deliveryFeeFor, type PublicOrder, type ShopPublic } from "../api";
import MapPicker from "../components/MapPicker";
import { minutesRange, reverseGeocode, roadKm, travelMinutes, type Point } from "../geo";
import {
  friendlyError, loadCart, loadMe, myOrders, newClientKey, rememberOrder, saveCart, saveMe, type SavedCart, type SavedLine,
} from "../customer";

type CartKey = string; // `${itemId}:${variantId ?? ""}`
interface CartLine { item: MenuItem; variantId: number | null; qty: number }
type Cart = Record<CartKey, CartLine>;

const keyOf = (itemId: number, variantId: number | null) => `${itemId}:${variantId ?? ""}`;
const unitPrice = (l: CartLine) => l.item.variants.find((v) => v.id === l.variantId)?.price ?? l.item.price;
const lineName = (l: CartLine) => {
  const v = l.item.variants.find((x) => x.id === l.variantId);
  return `${l.item.name}${v ? ` (${v.name})` : ""}`;
};

/** Rebuild the cart against the latest menu: current prices, drop items that are gone or out of stock. */
function reconcile(saved: SavedLine[], menu: Menu): { cart: Cart; removed: string[] } {
  const cart: Cart = {};
  const removed: string[] = [];
  for (const l of saved) {
    const item = menu.items.find((i) => i.id === l.itemId);
    if (!item) { removed.push("an item that's no longer on the menu"); continue; }
    if (!item.isAvailable) { removed.push(item.name); continue; }
    if (item.variants.length && !item.variants.some((v) => v.id === l.variantId)) { removed.push(item.name); continue; }
    const variantId = item.variants.length ? l.variantId : null;
    const k = keyOf(item.id, variantId);
    cart[k] = { item, variantId, qty: Math.min(99, Math.max(1, (cart[k]?.qty ?? 0) + Math.floor(l.qty))) };
  }
  return { cart, removed };
}
const toSaved = (cart: Cart): SavedLine[] => Object.values(cart).map((l) => ({ itemId: l.item.id, variantId: l.variantId, qty: l.qty }));

const ACTIVE = ["new", "accepted", "ready", "out_for_delivery"];
const STATUS_TEXT: Record<string, string> = {
  new: "Waiting for the shop to accept", accepted: "Being prepared", ready: "Ready", out_for_delivery: "On the way",
  completed: "Completed", cancelled: "Cancelled",
};

export default function Store() {
  const { slug = "demo-shop" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [menu, setMenu] = useState<Menu | null>(null);
  const [loadError, setLoadError] = useState("");
  const [activeCat, setActiveCat] = useState<number | "all">("all");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<Cart>({});
  const [draft, setDraft] = useState<Omit<SavedCart, "lines" | "savedAt">>(() => {
    const c = loadCart(slug);
    return { fulfilment: c?.fulfilment, payment: c?.payment, note: c?.note };
  });
  const restored = useRef(false);
  const leaving = useRef(false); // set while moving to the order page after a successful order
  const [notice, setNotice] = useState("");
  const [orders, setOrders] = useState<PublicOrder[]>([]);

  // ----- sheets follow the URL hash, so the phone's Back button closes them instead of leaving -----
  const hash = location.hash.replace(/^#/, "");
  const openSheet = (name: string) => navigate({ hash: name });
  const closeSheet = () => (location.key !== "default" ? navigate(-1) : navigate({ hash: "" }, { replace: true }));

  const loadMenu = useCallback(async () => {
    setLoadError("");
    try {
      const m = await api.menu(slug);
      setMenu(m);
      return m;
    } catch (e) {
      setLoadError(friendlyError(e));
      return null;
    }
  }, [slug]);
  useEffect(() => { loadMenu(); }, [loadMenu]);

  // ----- restore the saved cart once the menu is here -----
  useEffect(() => {
    if (!menu || restored.current) return;
    restored.current = true;
    const saved = loadCart(slug);
    if (saved?.lines.length) {
      const { cart: c, removed } = reconcile(saved.lines, menu);
      setCart(c);
      if (removed.length) setNotice(`Removed from your cart (no longer available): ${removed.join(", ")}.`);
    }
  }, [menu, slug]);

  // ----- save the cart on every change (after the first restore) -----
  useEffect(() => {
    if (!restored.current) return;
    saveCart(slug, { lines: toSaved(cart), ...draft });
  }, [cart, draft, slug]);

  // ----- "Order again": /s/<slug>?reorder=<code> -----
  const reorder = params.get("reorder");
  useEffect(() => {
    if (!menu || !reorder) return;
    api.order(reorder).then((o) => {
      const lines: SavedLine[] = [];
      for (const line of o.items) {
        const item = menu.items.find((i) => i.id === line.itemId);
        const variant = item?.variants.find((v) => line.name.endsWith(`(${v.name})`));
        lines.push({ itemId: line.itemId ?? -1, variantId: variant?.id ?? null, qty: line.qty });
      }
      const { cart: c, removed } = reconcile(lines, menu);
      restored.current = true;
      setCart(c);
      setNotice(removed.length ? `Added your last order. Not available now: ${removed.join(", ")}.` : "Added your last order to the cart.");
      navigate({ search: "", hash: Object.keys(c).length ? "cart" : "" }, { replace: true });
    }).catch(() => {
      setNotice("Couldn't load that order.");
      navigate({ search: "" }, { replace: true });
    });
  }, [menu, reorder, navigate]);

  // ----- my recent orders at this shop (remembered on this phone) -----
  useEffect(() => {
    const mine = myOrders().filter((o) => o.slug === slug).slice(0, 5);
    if (!mine.length) return;
    Promise.allSettled(mine.map((o) => api.order(o.code))).then((res) =>
      setOrders(res.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []))),
    );
  }, [slug]);
  const activeOrders = orders.filter((o) => ACTIVE.includes(o.status));

  const currency = menu?.shop.currency ?? "INR";
  const lines = Object.values(cart);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const subtotal = lines.reduce((s, l) => s + unitPrice(l) * l.qty, 0);

  const change = useCallback((item: MenuItem, variantId: number | null, delta: number) => {
    restored.current = true;
    setCart((c) => {
      const k = keyOf(item.id, variantId);
      const qty = (c[k]?.qty ?? 0) + delta;
      const next = { ...c };
      if (qty <= 0) delete next[k];
      else next[k] = { item, variantId, qty: Math.min(qty, 99) };
      return next;
    });
  }, []);

  // close the cart sheet automatically when it becomes empty
  useEffect(() => { if (hash === "cart" && menu && restored.current && count === 0 && !leaving.current) closeSheet(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [count, hash]);

  const visible = useMemo(() => {
    if (!menu) return [];
    const q = search.trim().toLowerCase();
    return menu.items.filter(
      (i) => (activeCat === "all" || i.categoryId === activeCat) && (!q || i.name.toLowerCase().includes(q) || (i.description ?? "").toLowerCase().includes(q)),
    );
  }, [menu, activeCat, search]);

  const grouped = useMemo(() => {
    if (!menu) return [];
    const groups = menu.categories
      .map((c) => ({ name: c.name, items: visible.filter((i) => i.categoryId === c.id) }))
      .filter((g) => g.items.length);
    const other = visible.filter((i) => !i.categoryId);
    if (other.length) groups.push({ name: "Other", items: other });
    return groups;
  }, [menu, visible]);

  if (loadError && !menu) {
    return (
      <div className="page center" style={{ paddingTop: 80 }}>
        <div className="error">{/not found/i.test(loadError) ? "This shop link doesn't exist. Check the link the shop sent you." : loadError}</div>
        <button className="btn" onClick={loadMenu}>Try again</button>
      </div>
    );
  }
  if (!menu) return <div className="page"><div className="skeleton" /><div className="skeleton" /><div className="skeleton" /></div>;

  const detailId = hash.startsWith("item-") ? Number(hash.slice(5)) : null;
  const detail = detailId ? menu.items.find((i) => i.id === detailId) ?? null : null;
  const prepText = menu.shop.pickupEnabled
    ? `Ready in about ${menu.shop.prepMinutes} min${menu.shop.deliveryEnabled ? " · delivery adds travel time" : ""}`
    : `Delivered in about ${menu.shop.prepMinutes + 10}+ min`;

  return (
    <>
      <header className="topbar" style={{ background: menu.shop.themeColor || undefined }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", minWidth: 0 }}>
          {menu.shop.logoUrl && <img className="logo" src={menu.shop.logoUrl} alt="" />}
          <div style={{ minWidth: 0 }}>
            <h1>{menu.shop.name}</h1>
            <small>
              {menu.shop.tagline ? `${menu.shop.tagline} · ` : ""}
              {menu.shop.isOpen ? "🟢 Open" : "🔴 Closed"}
              {menu.shop.openTime && menu.shop.closeTime ? ` · ${menu.shop.openTime}–${menu.shop.closeTime}` : ""}
            </small>
          </div>
        </div>
        {orders.length > 0 && (
          <button className="btn small light" onClick={() => openSheet("orders")}>🧾 My orders{activeOrders.length ? ` (${activeOrders.length})` : ""}</button>
        )}
      </header>

      <div className="page store">
        {activeOrders.map((o) => (
          <Link key={o.code} to={`/o/${o.code}`} className="active-order">
            <span>🧾 Order <strong>#{o.code}</strong> · {STATUS_TEXT[o.status]}{o.paymentMethod === "upi" && o.paymentStatus === "unpaid" ? " · not paid yet" : ""}</span>
            <span>Track →</span>
          </Link>
        ))}
        {!menu.shop.isOpen && <div className="notice">{menu.shop.closedMessage ?? "We're closed right now"}. You can browse and fill your cart, but ordering is paused.</div>}
        <ShopInfo shop={menu.shop} />
        {menu.shop.isOpen && <p className="muted" style={{ fontSize: ".85rem", margin: "2px 0 0" }}>⏱️ {prepText}</p>}
        {notice && <div className="notice" onClick={() => setNotice("")}>{notice} <small className="muted">(tap to hide)</small></div>}

        <div className="sticky-tools">
          <div className="search">
            <input placeholder="Search items…" value={search} onChange={(e) => setSearch(e.target.value)} enterKeyHint="search" />
            {search && <button className="clear" aria-label="Clear search" onClick={() => setSearch("")}>×</button>}
          </div>
          <div className="tabs">
            <button className={`tab ${activeCat === "all" ? "active" : ""}`} onClick={() => setActiveCat("all")}>All</button>
            {menu.categories.map((c) => (
              <button key={c.id} className={`tab ${activeCat === c.id ? "active" : ""}`} onClick={() => setActiveCat(c.id)}>{c.name}</button>
            ))}
          </div>
        </div>

        {grouped.length === 0 && (
          <p className="muted center">
            No items found{search ? ` for “${search}”` : ""}. {search && <button className="btn small light" onClick={() => setSearch("")}>Clear search</button>}
          </p>
        )}
        {grouped.map((g) => (
          <section key={g.name}>
            <h2 className="section-title">{g.name}</h2>
            {g.items.map((item) => (
              <ItemRow key={item.id} item={item} currency={currency} cart={cart} onChange={change} onOpen={() => openSheet(`item-${item.id}`)} />
            ))}
          </section>
        ))}
        <div style={{ height: 90 }} />
      </div>

      {count > 0 && hash !== "cart" && (
        <button className="cartbar" onClick={() => openSheet("cart")}>
          <span>🛒 {count} item{count > 1 ? "s" : ""} · {money(subtotal, currency)}</span>
          <span>{menu.shop.isOpen ? "Checkout →" : "View cart →"}</span>
        </button>
      )}

      {detail && <ItemSheet item={detail} currency={currency} cart={cart} onChange={change} onClose={closeSheet} />}

      {hash === "orders" && (
        <div className="sheet-bg" onClick={closeSheet}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="row"><h2>My orders</h2><div style={{ flex: "0 0 auto" }}><button className="btn small light" onClick={closeSheet}>Close</button></div></div>
            {orders.map((o) => (
              <Link key={o.code} to={`/o/${o.code}`} className="order-link">
                <div><strong>#{o.code}</strong> · {new Date(o.createdAt).toLocaleDateString([], { day: "numeric", month: "short" })} · {money(o.total, o.currency)}</div>
                <span className={`badge ${ACTIVE.includes(o.status) ? "blue" : o.status === "cancelled" ? "red" : ""}`}>{STATUS_TEXT[o.status] ?? o.status}</span>
              </Link>
            ))}
            <p className="muted" style={{ fontSize: ".8rem" }}>Orders placed on this phone.</p>
          </div>
        </div>
      )}

      {hash === "cart" && count > 0 && (
        <Checkout
          slug={slug}
          currency={currency}
          lines={lines}
          subtotal={subtotal}
          shop={menu.shop}
          draft={draft}
          onDraft={(d) => setDraft((x) => ({ ...x, ...d }))}
          onChange={change}
          onClose={closeSheet}
          onMenuChanged={async () => {
            const m = await loadMenu();
            if (!m) return [];
            const { cart: c, removed } = reconcile(toSaved(cart), m);
            setCart(c);
            return removed;
          }}
          onDone={(order, extra) => {
            leaving.current = true;
            rememberOrder({ code: order.code, slug, shopName: menu.shop.name, total: order.total, currency, createdAt: String(order.createdAt), ...extra });
            setCart({});
            setDraft({});
            saveCart(slug, null);
            navigate(`/o/${order.code}`, { replace: true }); // Back from the order page returns to the menu, not the cart
          }}
        />
      )}
    </>
  );
}

function Stepper({ qty, onMinus, onPlus, label }: { qty: number; onMinus: () => void; onPlus: () => void; label: string }) {
  return (
    <div className="qty">
      <button onClick={onMinus} aria-label={`Remove one ${label}`}>−</button>
      <span aria-live="polite">{qty}</span>
      <button onClick={onPlus} aria-label={`Add one more ${label}`} disabled={qty >= 99}>+</button>
    </div>
  );
}

function ItemRow({ item, currency, cart, onChange, onOpen }: {
  item: MenuItem; currency: string; cart: Cart;
  onChange: (item: MenuItem, variantId: number | null, delta: number) => void;
  onOpen: () => void;
}) {
  const options = item.variants.length ? item.variants.map((v) => ({ id: v.id as number | null, label: v.name, price: v.price })) : [{ id: null, label: "", price: item.price }];
  const inCart = options.reduce((s, o) => s + (cart[keyOf(item.id, o.id)]?.qty ?? 0), 0);
  return (
    <div className={`card item ${item.isAvailable ? "" : "off"}`}>
      {item.photoUrl ? (
        <button className="thumb" onClick={onOpen} aria-label={`Photo and details of ${item.name}`}><img src={item.photoUrl} alt="" loading="lazy" /></button>
      ) : null}
      <div className="info">
        <button className="name link-like" onClick={onOpen}>{item.name}{inCart > 0 && <span className="in-cart">{inCart} in cart</span>}</button>
        {item.description && <div className="desc clamp">{item.description}</div>}
        {!item.isAvailable && <span className="badge red">Out of stock</span>}
        {item.isAvailable &&
          options.map((o) => {
            const qty = cart[keyOf(item.id, o.id)]?.qty ?? 0;
            return (
              <div key={String(o.id)} className="row" style={{ marginTop: 6 }}>
                <div className="price">
                  {o.label && <span className="muted" style={{ fontWeight: 400 }}>{o.label} · </span>}
                  {money(o.price, currency)}
                </div>
                <div style={{ flex: "0 0 auto" }}>
                  {qty === 0 ? (
                    <button className="btn small ghost" onClick={() => onChange(item, o.id, 1)}>Add</button>
                  ) : (
                    <Stepper qty={qty} label={item.name} onMinus={() => onChange(item, o.id, -1)} onPlus={() => onChange(item, o.id, 1)} />
                  )}
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}

function ItemSheet({ item, currency, cart, onChange, onClose }: {
  item: MenuItem; currency: string; cart: Cart;
  onChange: (item: MenuItem, variantId: number | null, delta: number) => void;
  onClose: () => void;
}) {
  const options = item.variants.length ? item.variants.map((v) => ({ id: v.id as number | null, label: v.name, price: v.price })) : [{ id: null, label: "", price: item.price }];
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet item-sheet" onClick={(e) => e.stopPropagation()}>
        {item.photoUrl && <img className="hero" src={item.photoUrl} alt={item.name} />}
        <h2>{item.name}</h2>
        {item.description && <p style={{ marginTop: 0 }}>{item.description}</p>}
        {!item.isAvailable && <div className="notice">Out of stock right now.</div>}
        {item.isAvailable && options.map((o) => {
          const qty = cart[keyOf(item.id, o.id)]?.qty ?? 0;
          return (
            <div key={String(o.id)} className="row" style={{ padding: "8px 0", borderTop: "1px solid var(--line)" }}>
              <div className="price">{o.label && <span>{o.label} · </span>}{money(o.price, currency)}</div>
              <div style={{ flex: "0 0 auto" }}>
                {qty === 0 ? <button className="btn small" onClick={() => onChange(item, o.id, 1)}>Add</button>
                  : <Stepper qty={qty} label={item.name} onMinus={() => onChange(item, o.id, -1)} onPlus={() => onChange(item, o.id, 1)} />}
              </div>
            </div>
          );
        })}
        <button className="btn block light" style={{ marginTop: 12 }} onClick={onClose}>Back to menu</button>
      </div>
    </div>
  );
}

function ShopInfo({ shop }: { shop: ShopPublic }) {
  const c = shop.currency;
  const bits: string[] = [];
  if (shop.minOrder > 0) bits.push(`Min. order ${money(shop.minOrder, c)}`);
  if (shop.deliveryEnabled) {
    if (shop.feePerKm > 0) bits.push(`Delivery ${money(shop.deliveryFee, c)} + ${money(shop.feePerKm, c)}/km`);
    else bits.push(shop.deliveryFee > 0 ? `Delivery ${money(shop.deliveryFee, c)}` : "Free delivery");
    if (shop.deliveryRadiusKm) bits.push(`within ${shop.deliveryRadiusKm} km`);
    if (shop.deliveryFee > 0 && shop.freeDeliveryAbove) bits.push(`free above ${money(shop.freeDeliveryAbove, c)}`);
  } else bits.push("Pickup only");
  if (!shop.pickupEnabled) bits.push("Delivery only");
  const pay = [shop.upiEnabled && "UPI", shop.cashEnabled && "Cash"].filter(Boolean).join(" / ");
  if (pay) bits.push(`Pay by ${pay}`);
  return <p className="muted" style={{ fontSize: ".85rem", margin: "8px 0 0" }}>{bits.join(" · ")}</p>;
}

/** Phone check matching the server: 10 digits in India (or 91 + 10), otherwise 8–15 digits. */
function phoneProblem(phone: string, currency: string): string | null {
  const d = phone.replace(/\D/g, "");
  if (!d) return "Enter your WhatsApp number";
  if (currency === "INR") {
    if (d.length === 10 && /^[6-9]/.test(d)) return null;
    if (d.length === 12 && d.startsWith("91") && /^[6-9]/.test(d.slice(2))) return null;
    return "Enter a 10-digit Indian mobile number";
  }
  return d.length >= 8 && d.length <= 15 ? null : "Enter the number with country code, e.g. 9715XXXXXXXX";
}

function Checkout({ slug, currency, lines, subtotal, shop, draft, onDraft, onChange, onClose, onMenuChanged, onDone }: {
  slug: string;
  currency: string;
  lines: CartLine[];
  subtotal: number;
  shop: ShopPublic;
  draft: Omit<SavedCart, "lines" | "savedAt">;
  onDraft: (d: Partial<Omit<SavedCart, "lines" | "savedAt">>) => void;
  onChange: (item: MenuItem, variantId: number | null, delta: number) => void;
  onClose: () => void;
  onMenuChanged: () => Promise<string[]>;
  onDone: (order: PublicOrder, extra: { address: string | null; note: string | null; fulfilment: string }) => void;
}) {
  const me = useMemo(loadMe, []);
  const [name, setName] = useState(me.name);
  const [phone, setPhone] = useState(me.phone);
  const [remember, setRemember] = useState(true);
  const [website, setWebsite] = useState(""); // hidden spam trap
  const defaultFulfilment = shop.pickupEnabled ? "pickup" : "delivery";
  const fulfilment = draft.fulfilment && (draft.fulfilment === "pickup" ? shop.pickupEnabled : shop.deliveryEnabled) ? draft.fulfilment : defaultFulfilment;
  const defaultPayment = shop.cashEnabled || !shop.upiEnabled ? "cash" : "upi";
  const payment = draft.payment && (draft.payment === "upi" ? shop.upiEnabled : shop.cashEnabled) ? draft.payment : defaultPayment;
  const note = draft.note ?? "";
  const [point, setPoint] = useState<Point | null>(me.lat != null && me.lng != null ? { lat: me.lat, lng: me.lng } : null);
  const shopPoint = shop.lat != null && shop.lng != null ? { lat: shop.lat, lng: shop.lng } : null;
  const km = fulfilment === "delivery" && point && shopPoint ? roadKm(shopPoint, point) : null;
  const outside = km != null && !!shop.deliveryRadiusKm && km > shop.deliveryRadiusKm;
  const needPin = fulfilment === "delivery" && shop.needsLocation && !point;
  const fee = deliveryFeeFor(shop, fulfilment, subtotal, km);
  const etaMinutes = shop.prepMinutes + (fulfilment === "delivery" ? travelMinutes(km ?? 3) : 0);
  const total = subtotal + fee;
  const shortBy = shop.minOrder > 0 ? shop.minOrder - subtotal : 0;
  const [address, setAddress] = useState(me.address);
  const addressTouched = useRef(Boolean(me.address));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempted, setAttempted] = useState(false);
  const clientKey = useRef(newClientKey()); // same key for retries of this checkout

  async function pickPoint(p: Point) {
    setPoint(p);
    if (!addressTouched.current) {
      const a = await reverseGeocode(p);
      if (a && !addressTouched.current) setAddress(a);
    }
  }

  const problems = {
    name: name.trim().length < 2 ? "Enter your name" : null,
    phone: phoneProblem(phone, currency),
    address: fulfilment === "delivery" && address.trim().length < 5 ? "Enter your house / flat number and street" : null,
  };
  const hardBlock = busy || !shop.isOpen || shortBy > 0 || needPin || outside;

  async function submit() {
    setAttempted(true);
    setError("");
    const first = Object.entries(problems).find(([, v]) => v);
    if (first) {
      document.getElementById(`f-${first[0]}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setBusy(true);
    try {
      const order = await api.placeOrder(slug, {
        customerName: name.trim(),
        customerPhone: phone,
        fulfilment,
        address: fulfilment === "delivery" ? address.trim() : null,
        paymentMethod: payment,
        lat: fulfilment === "delivery" ? point?.lat ?? null : null,
        lng: fulfilment === "delivery" ? point?.lng ?? null : null,
        note: note.trim() || null,
        items: lines.map((l) => ({ itemId: l.item.id, variantId: l.variantId, qty: l.qty })),
        clientKey: clientKey.current,
        website,
      });
      saveMe(remember ? { name: name.trim(), phone, address, ...(point ? { lat: point.lat, lng: point.lng } : {}) } : null);
      onDone(order, { address: fulfilment === "delivery" ? address.trim() : null, note: note.trim() || null, fulfilment });
    } catch (e) {
      const msg = friendlyError(e);
      // The menu changed while they were shopping (price, stock, item removed): refresh and explain.
      if (/out of stock|not found|choose an option/i.test(msg)) {
        const removed = await onMenuChanged();
        setError(removed.length ? `Sorry, these are no longer available and were removed: ${removed.join(", ")}. Please check your order again.` : `${msg}. The menu was refreshed – please check your order.`);
        clientKey.current = newClientKey();
      } else setError(msg);
    } finally {
      setBusy(false);
    }
  }

  const fieldError = (k: keyof typeof problems) => (attempted && problems[k] ? <div className="field-error">{problems[k]}</div> : null);

  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ marginBottom: 6 }}>
          <h2>Your order</h2>
          <div style={{ textAlign: "right", flex: "0 0 auto" }}>
            <button className="btn small light" onClick={onClose}>+ Add more</button>
          </div>
        </div>
        {lines.map((l) => (
          <div key={keyOf(l.item.id, l.variantId)} className="row" style={{ padding: "6px 0" }}>
            <div>
              {lineName(l)}
              <div className="muted" style={{ fontSize: ".85rem" }}>{l.qty} × {money(unitPrice(l), currency)} = {money(unitPrice(l) * l.qty, currency)}</div>
            </div>
            <div style={{ flex: "0 0 auto" }}>
              <Stepper qty={l.qty} label={l.item.name} onMinus={() => onChange(l.item, l.variantId, -1)} onPlus={() => onChange(l.item, l.variantId, 1)} />
            </div>
          </div>
        ))}
        <div className="row" style={{ borderTop: "1px solid var(--line)", paddingTop: 10, marginTop: 6 }}>
          <span>Items</span>
          <span style={{ textAlign: "right" }}>{money(subtotal, currency)}</span>
        </div>
        {fulfilment === "delivery" && (
          <div className="row">
            <span>Delivery fee{km != null ? <span className="muted"> · {km} km</span> : null}</span>
            <span style={{ textAlign: "right" }}>{needPin ? "set location" : fee ? money(fee, currency) : "Free"}</span>
          </div>
        )}
        <div className="row" style={{ fontWeight: 700 }}>
          <span>Total</span>
          <span style={{ textAlign: "right" }}>{money(total, currency)}</span>
        </div>
        {shortBy > 0 && <div className="notice">Minimum order is {money(shop.minOrder, currency)}. Add {money(shortBy, currency)} more.</div>}

        <label htmlFor="f-name">Your name</label>
        <input id="f-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Anu" autoComplete="name" maxLength={80} />
        {fieldError("name")}
        <label htmlFor="f-phone">WhatsApp number</label>
        <input id="f-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={currency === "INR" ? "e.g. 98765 43210" : "e.g. 971 50 123 4567"} inputMode="tel" autoComplete="tel" />
        {fieldError("phone")}
        <small className="muted">Order updates come on WhatsApp.</small>

        {shop.pickupEnabled && shop.deliveryEnabled && <label>Pickup or delivery</label>}
        {shop.pickupEnabled && shop.deliveryEnabled ? (
          <div className="seg">
            <button className={fulfilment === "pickup" ? "on" : ""} onClick={() => onDraft({ fulfilment: "pickup" })}>🏪 Pickup</button>
            <button className={fulfilment === "delivery" ? "on" : ""} onClick={() => onDraft({ fulfilment: "delivery" })}>🛵 Delivery</button>
          </div>
        ) : (
          <p className="muted" style={{ margin: "10px 0 0" }}>{shop.deliveryEnabled ? "🛵 Delivery only" : "🏪 Pickup only"}</p>
        )}
        {fulfilment === "delivery" && (
          <>
            <label>Delivery location {shop.needsLocation ? "" : "(optional, helps the delivery person)"}</label>
            <MapPicker value={point} onChange={pickPoint} shop={shopPoint} radiusKm={shop.deliveryRadiusKm} height={220} />
            {outside && <div className="error">Sorry, we deliver only within {shop.deliveryRadiusKm} km. This spot is about {km} km away.{shop.pickupEnabled ? " Choose pickup or another address." : ""}</div>}
            <label htmlFor="f-address">Address details</label>
            <textarea id="f-address" value={address} onChange={(e) => { addressTouched.current = true; setAddress(e.target.value); }} placeholder="House / flat no., street, landmark" maxLength={300} />
            {fieldError("address")}
          </>
        )}
        {!outside && !needPin && (
          <p className="eta-line">⏱️ {fulfilment === "delivery" ? `Arrives in ${minutesRange(etaMinutes)}` : `Ready for pickup in ${minutesRange(etaMinutes)}`}</p>
        )}

        {(shop.upiEnabled || shop.cashEnabled) && (
          <>
            <label>Payment</label>
            <div className="seg">
              {shop.upiEnabled && <button className={payment === "upi" ? "on" : ""} onClick={() => onDraft({ payment: "upi" })}>📱 UPI</button>}
              {shop.cashEnabled && (
                <button className={payment === "cash" ? "on" : ""} onClick={() => onDraft({ payment: "cash" })}>
                  💵 Cash {fulfilment === "delivery" ? "on delivery" : "at pickup"}
                </button>
              )}
            </div>
            {payment === "upi" && <small className="muted">After placing the order you'll get a Pay button and QR code (GPay, PhonePe, Paytm). The money goes straight to the shop.</small>}
          </>
        )}

        <label htmlFor="f-note">Note for the shop (optional)</label>
        <input id="f-note" value={note} onChange={(e) => onDraft({ note: e.target.value })} placeholder="Less spicy, extra sauce…" maxLength={300} />
        <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} name="website" />
        <label className="switch" style={{ marginTop: 10 }}><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember my details on this phone</label>

        {!shop.isOpen && <div className="notice">{shop.closedMessage ?? "The shop is closed right now"}. Your cart is saved – come back when they open.</div>}
        {needPin && <div className="notice">Set your delivery location on the map to see the fee and place the order.</div>}
        {error && <div className="error" role="alert">{error}</div>}
        <div className="spacer" />
        <button className="btn block" disabled={hardBlock} onClick={submit}>
          {busy ? "Placing order…" : `Place order · ${money(total, currency)}`}
        </button>
        <p className="muted center" style={{ fontSize: ".8rem" }}>
          {payment === "upi" ? "You'll pay on the next screen." : `Pay ${fulfilment === "delivery" ? "when it arrives" : "when you pick it up"}.`} Confirmation comes on WhatsApp.
        </p>
      </div>
    </div>
  );
}
