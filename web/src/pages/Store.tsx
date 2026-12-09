import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, money, type Menu, type MenuItem, deliveryFeeFor, type PublicOrder, type ShopPublic, whenText } from "../api";
import MapPicker from "../components/MapPicker";
import Icon from "../components/Icon";
import { minutesRange, reverseGeocode, roadKm, travelMinutes, type Point } from "../geo";
import {
  friendlyError, loadCart, loadMe, myOrders, newClientKey, rememberOrder, saveCart, saveMe, type SavedCart, type SavedLine,
} from "../customer";

type CartKey = string; // `${itemId}:${variantId ?? ""}`
interface CartLine { item: MenuItem; variantId: number | null; qty: number; note?: string }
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
    cart[k] = { item, variantId, qty: Math.min(99, Math.max(1, (cart[k]?.qty ?? 0) + Math.floor(l.qty))), note: l.note ?? cart[k]?.note };
  }
  return { cart, removed };
}
const toSaved = (cart: Cart): SavedLine[] => Object.values(cart).map((l) => ({ itemId: l.item.id, variantId: l.variantId, qty: l.qty, ...(l.note ? { note: l.note } : {}) }));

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
    return { fulfilment: c?.fulfilment, payment: c?.payment, note: c?.note, when: c?.when };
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
      else next[k] = { item, variantId, qty: Math.min(qty, 99), note: c[k]?.note };
      return next;
    });
  }, []);
  const setNote = useCallback((item: MenuItem, variantId: number | null, note: string) => {
    setCart((c) => {
      const k = keyOf(item.id, variantId);
      return c[k] ? { ...c, [k]: { ...c[k], note: note.slice(0, 140) } } : c;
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
    if (other.length) groups.push({ name: groups.length ? "Other" : "Menu", items: other });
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
  const shop = menu.shop;
  const deliveryOn = shop.deliveryEnabled && !shop.deliveryPausedUntil;
  const theme = { ["--brand" as string]: shop.themeColor || undefined } as React.CSSProperties;

  return (
    <div className="store-bg" style={theme}>
      <header className="store-header">
        {shop.logoUrl ? <img className="store-logo" src={shop.logoUrl} alt="" /> : <div className="store-logo letter" aria-hidden>{shop.name.slice(0, 1)}</div>}
        <div style={{ minWidth: 0 }}>
          <h1>{shop.name}</h1>
          {shop.tagline && <p className="tagline">{shop.tagline}</p>}
        </div>
        {orders.length > 0 && (
          <div className="head-actions">
            <button className="btn small light" onClick={() => openSheet("orders")}>
              <Icon name="receipt" size={16} /> My orders{activeOrders.length ? ` · ${activeOrders.length}` : ""}
            </button>
          </div>
        )}
      </header>
      <div className="store-facts"><ShopFacts shop={shop} /></div>

      <div className="page store">
        {!shop.isOpen && (
          <div className="banner warn"><Icon name="clock" /><div><strong>{shop.closedMessage ?? "Closed right now"}</strong><br />
            {shop.preorderSlots.length ? "You can still order for later – pick a date and time at checkout." : "You can browse and fill your cart; ordering opens when the shop opens."}</div></div>
        )}
        {shop.isOpen && shop.busy && <div className="banner warn"><Icon name="zap" /><div><strong>The kitchen is busy</strong><br />Orders are taking about {shop.busy.extraMinutes} minutes longer than usual.</div></div>}
        {shop.isOpen && shop.deliveryEnabled && shop.deliveryPausedText && (
          <div className="banner info"><Icon name="pause" /><div><strong>{shop.deliveryPausedText}</strong>{shop.pickupEnabled ? <><br />Pickup orders are still welcome.</> : null}</div></div>
        )}
        {activeOrders.map((o) => (
          <Link key={o.code} to={`/o/${o.code}`} className="active-order">
            <span className="ao-icon"><Icon name="receipt" /></span>
            <span className="ao-text">
              <strong>Order #{o.code} · {STATUS_TEXT[o.status]}</strong>
              <span>{o.paymentMethod === "upi" && o.paymentStatus === "unpaid" ? "Payment pending · " : ""}Tap to track</span>
            </span>
            <Icon name="chevronRight" />
          </Link>
        ))}
        {notice && <div className="notice" onClick={() => setNotice("")} role="status"><Icon name="info" /><div>{notice}</div></div>}

        <div className="sticky-tools">
          <div className="search">
            <Icon name="search" />
            <input placeholder={`Search in ${shop.name}`} value={search} onChange={(e) => setSearch(e.target.value)} enterKeyHint="search" aria-label="Search items" />
            {search && <button className="clear" aria-label="Clear search" onClick={() => setSearch("")}><Icon name="x" /></button>}
          </div>
          <div className="tabs" role="tablist">
            <button className={`tab ${activeCat === "all" ? "active" : ""}`} onClick={() => setActiveCat("all")}>All</button>
            {menu.categories.map((c) => (
              <button key={c.id} className={`tab ${activeCat === c.id ? "active" : ""}`} onClick={() => setActiveCat(c.id)}>{c.name}</button>
            ))}
          </div>
        </div>

        {grouped.length === 0 && (
          <div className="empty">
            <Icon name="search" size={28} />
            <strong>No items found{search ? ` for “${search}”` : ""}</strong>
            {search && <button className="btn small light" onClick={() => setSearch("")}>Clear search</button>}
          </div>
        )}
        {grouped.map((g) => (
          <section key={g.name}>
            <h2 className="section-title">{g.name}<small>{g.items.length}</small></h2>
            {g.items.map((item) => (
              <ItemRow key={item.id} item={item} currency={currency} cart={cart} onChange={change} onOpen={() => openSheet(`item-${item.id}`)} />
            ))}
          </section>
        ))}
        <div style={{ height: 90 }} />
      </div>

      {count > 0 && hash !== "cart" && (
        <button className="cartbar" onClick={() => openSheet("cart")}>
          <span className="cb-left"><small>{count} item{count > 1 ? "s" : ""} added</small><strong>{money(subtotal, currency)}</strong></span>
          <span className="cb-right">View cart <Icon name="chevronRight" /></span>
        </button>
      )}

      {detail && <ItemSheet item={detail} currency={currency} cart={cart} onChange={change} onClose={closeSheet} />}

      {hash === "orders" && (
        <div className="sheet-bg" onClick={closeSheet}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><h2>My orders</h2><button className="icon-btn" aria-label="Close" onClick={closeSheet}><Icon name="x" /></button></div>
            {orders.map((o) => (
              <Link key={o.code} to={`/o/${o.code}`} className="order-link">
                <div>
                  <strong>#{o.code}</strong>
                  <div className="muted" style={{ fontSize: ".84rem" }}>{new Date(o.createdAt).toLocaleDateString([], { day: "numeric", month: "short" })} · {o.items.length} item{o.items.length > 1 ? "s" : ""} · {money(o.total, o.currency)}</div>
                </div>
                <span className={`badge dot ${ACTIVE.includes(o.status) ? "blue" : o.status === "cancelled" ? "red" : "green"}`}>{STATUS_TEXT[o.status] ?? o.status}</span>
              </Link>
            ))}
            <p className="hint">Orders placed on this phone.</p>
          </div>
        </div>
      )}

      {hash === "cart" && count > 0 && (
        <Checkout
          slug={slug}
          currency={currency}
          lines={lines}
          subtotal={subtotal}
          shop={shop}
          deliveryOn={deliveryOn}
          draft={draft}
          onDraft={(d) => setDraft((x) => ({ ...x, ...d }))}
          onChange={change}
          onNote={setNote}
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
            rememberOrder({ code: order.code, slug, shopName: shop.name, total: order.total, currency, createdAt: String(order.createdAt), cancelToken: order.cancelToken, ...extra });
            setCart({});
            setDraft({});
            saveCart(slug, null);
            navigate(`/o/${order.code}`, { replace: true }); // Back from the order page returns to the menu, not the cart
          }}
        />
      )}
    </div>
  );
}

function Stepper({ qty, onMinus, onPlus, label, variant = "", max = 99 }: { qty: number; onMinus: () => void; onPlus: () => void; label: string; variant?: string; max?: number }) {
  return (
    <div className={`qty ${variant}`}>
      <button onClick={onMinus} aria-label={`Remove one ${label}`}><Icon name="minus" size={16} strokeWidth={2.4} /></button>
      <span aria-live="polite">{qty}</span>
      <button onClick={onPlus} aria-label={`Add one more ${label}`} disabled={qty >= Math.min(99, max)}><Icon name="plus" size={16} strokeWidth={2.4} /></button>
    </div>
  );
}

function ItemRow({ item, currency, cart, onChange, onOpen }: {
  item: MenuItem; currency: string; cart: Cart;
  onChange: (item: MenuItem, variantId: number | null, delta: number) => void;
  onOpen: () => void;
}) {
  const hasOptions = item.variants.length > 0;
  const inCart = hasOptions ? item.variants.reduce((s, v) => s + (cart[keyOf(item.id, v.id)]?.qty ?? 0), 0) : cart[keyOf(item.id, null)]?.qty ?? 0;
  const fromPrice = hasOptions ? Math.min(...item.variants.map((v) => v.price)) : item.price;
  let control: React.ReactNode;
  if (!item.isAvailable) control = <button className="add-btn sold" disabled>Sold out</button>;
  else if (hasOptions) control = inCart > 0
    ? <button className="add-btn" onClick={onOpen}>{inCart} ADDED</button>
    : <button className="add-btn" onClick={onOpen} aria-label={`Add ${item.name}`}>ADD<span className="plus">+</span></button>;
  else control = inCart > 0
    ? <Stepper qty={inCart} max={item.stockQty ?? 99} label={item.name} onMinus={() => onChange(item, null, -1)} onPlus={() => onChange(item, null, 1)} />
    : <button className="add-btn" onClick={() => onChange(item, null, 1)} aria-label={`Add ${item.name}`}>ADD</button>;
  return (
    <div className={`menu-item ${item.isAvailable ? "" : "off"}`}>
      <div className="info">
        {(item.foodType || item.tags?.length > 0) && <ItemMarks item={item} />}
        <button className="name link-like" onClick={onOpen}>{item.name}</button>
        <div className="price">{hasOptions ? <span className="muted" style={{ fontWeight: 500 }}>from </span> : null}{money(fromPrice, currency)}</div>
        {hasOptions && <div className="variants-hint">{item.variants.map((v) => v.name).join(" · ")}</div>}
        {item.isAvailable && item.stockQty != null && item.stockQty <= 5 && <div className="stock-hint">Only {item.stockQty} left</div>}
        {item.leadHours > 0 && <div className="lead-hint"><Icon name="calendar" size={13} /> Order {item.leadHours >= 24 && item.leadHours % 24 === 0 ? `${item.leadHours / 24} day${item.leadHours > 24 ? "s" : ""}` : `${item.leadHours} hours`} ahead</div>}
        {item.description && <div className="desc clamp">{item.description}</div>}
      </div>
      <div className={`media ${item.photoUrl ? "" : "no-photo"}`}>
        {item.photoUrl && <button className="photo" onClick={onOpen} aria-label={`Photo and details of ${item.name}`}><img src={item.photoUrl} alt="" loading="lazy" /></button>}
        <div className="add-wrap">{control}</div>
        {hasOptions && item.isAvailable && !item.photoUrl && <div className="customise">Options</div>}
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
        {(item.foodType || item.tags?.length > 0) && <ItemMarks item={item} />}
        <div className="sheet-head" style={{ marginBottom: 6 }}><h2>{item.name}</h2><button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button></div>
        {item.description && <p className="muted" style={{ marginTop: 0 }}>{item.description}</p>}
        {!item.isAvailable && <div className="notice"><Icon name="info" />Sold out right now.</div>}
        {item.isAvailable && item.variants.length > 0 && <h4 style={{ margin: "14px 0 0", fontSize: ".8rem", textTransform: "uppercase", letterSpacing: ".05em", color: "var(--muted)" }}>Choose an option</h4>}
        {item.isAvailable && options.map((o) => {
          const qty = cart[keyOf(item.id, o.id)]?.qty ?? 0;
          return (
            <div key={String(o.id)} className="option-row">
              <div><div style={{ fontWeight: 600 }}>{o.label || "Price"}</div><div className="muted">{money(o.price, currency)}</div></div>
              {qty === 0 ? <button className="add-btn" style={{ boxShadow: "none" }} onClick={() => onChange(item, o.id, 1)}>ADD</button>
                : <Stepper qty={qty} label={item.name} variant="compact" onMinus={() => onChange(item, o.id, -1)} onPlus={() => onChange(item, o.id, 1)} />}
            </div>
          );
        })}
        <button className="btn block" style={{ marginTop: 16 }} onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

const TAG_LABEL: Record<string, string> = { bestseller: "Bestseller", spicy: "Spicy", new: "New", chefs: "Chef's special" };
/** Indian food-type mark (green square = veg, red = non-veg, yellow = egg) + tags like Bestseller. */
function ItemMarks({ item }: { item: MenuItem }) {
  return (
    <div className="marks">
      {item.foodType && <span className={`food-mark ${item.foodType}`} title={{ veg: "Vegetarian", nonveg: "Non-vegetarian", egg: "Contains egg" }[item.foodType]} aria-label={{ veg: "Vegetarian", nonveg: "Non-vegetarian", egg: "Contains egg" }[item.foodType]}><i /></span>}
      {item.tags?.map((t) => <span key={t} className={`item-tag ${t}`}>{TAG_LABEL[t] ?? t}</span>)}
    </div>
  );
}

function ShopFacts({ shop }: { shop: ShopPublic }) {
  const c = shop.currency;
  const deliveryOn = shop.deliveryEnabled && !shop.deliveryPausedUntil;
  let delivery: { title: string; sub: string };
  if (!shop.deliveryEnabled) delivery = { title: "Pickup only", sub: "Collect from the shop" };
  else if (!deliveryOn) delivery = { title: shop.pickupEnabled ? "Pickup only" : "Paused", sub: "Delivery paused" };
  else {
    const fee = shop.deliveryFee > 0 ? money(shop.deliveryFee, c) + (shop.feePerKm > 0 ? ` + ${money(shop.feePerKm, c)}/km` : "") : shop.feePerKm > 0 ? `${money(shop.feePerKm, c)}/km` : "Free";
    const subs = [shop.deliveryRadiusKm ? `Within ${shop.deliveryRadiusKm} km` : null, shop.freeDeliveryAbove && (shop.deliveryFee > 0 || shop.feePerKm > 0) ? `Free over ${money(shop.freeDeliveryAbove, c)}` : null].filter(Boolean);
    delivery = { title: fee === "Free" ? "Free delivery" : `Delivery ${fee}`, sub: subs.join(" · ") || "To your door" };
  }
  const pay = [shop.upiEnabled && "UPI", shop.cashEnabled && "Cash"].filter(Boolean).join(" · ");
  return (
    <>
      <div className="facts">
        <div>
          <strong><i className={`open-dot ${shop.isOpen ? "" : "closed"}`} /> {shop.isOpen ? "Open" : "Closed"}</strong>
          <span>{shop.openTime && shop.closeTime ? `${shop.openTime} – ${shop.closeTime}` : "Today"}</span>
        </div>
        <div>
          <strong><Icon name="clock" size={15} /> {minutesRange(shop.prepMinutes)}</strong>
          <span>{shop.busy ? "Kitchen busy" : shop.pickupEnabled ? "Ready for pickup" : "Preparation"}</span>
        </div>
        <div>
          <strong><Icon name={deliveryOn ? "scooter" : "store"} size={15} /> {delivery.title}</strong>
          <span>{delivery.sub}</span>
        </div>
      </div>
      {(shop.minOrder > 0 || pay) && (
        <div className="store-info-line">
          {shop.minOrder > 0 && <span><Icon name="bag" size={14} />Minimum order {money(shop.minOrder, c)}</span>}
          {pay && <span><Icon name="wallet" size={14} />Pay by {pay}</span>}
        </div>
      )}
    </>
  );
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

function Checkout({ slug, currency, lines, subtotal, shop, deliveryOn, draft, onDraft, onChange, onNote, onClose, onMenuChanged, onDone }: {
  slug: string;
  currency: string;
  lines: CartLine[];
  subtotal: number;
  shop: ShopPublic;
  deliveryOn: boolean; // delivery offered and not paused right now
  draft: Omit<SavedCart, "lines" | "savedAt">;
  onDraft: (d: Partial<Omit<SavedCart, "lines" | "savedAt">>) => void;
  onChange: (item: MenuItem, variantId: number | null, delta: number) => void;
  onNote: (item: MenuItem, variantId: number | null, note: string) => void;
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
  const fulfilment = draft.fulfilment && (draft.fulfilment === "pickup" ? shop.pickupEnabled : deliveryOn) ? draft.fulfilment : defaultFulfilment;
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
  const noWayToGetIt = fulfilment === "delivery" && !deliveryOn; // delivery-only shop with delivery paused
  // ----- when: as soon as possible, or a pre-order time -----
  const leadHours = Math.max(0, ...lines.map((l) => l.item.leadHours ?? 0));
  const earliest = Date.now() + Math.max(shop.prepMinutes, leadHours * 60) * 60_000 - 60_000;
  const slots = shop.preorderSlots.map((d) => ({ day: d.day, times: d.times.filter((t) => new Date(t).getTime() >= earliest) })).filter((d) => d.times.length);
  const asapOk = shop.isOpen && leadHours === 0;
  const canSchedule = slots.length > 0;
  const chosen = draft.when && slots.some((d) => d.times.includes(draft.when!)) ? draft.when : null;
  const mode: "asap" | "later" = !asapOk ? "later" : draft.when ? "later" : "asap";
  const when = chosen ?? (mode === "later" ? slots[0]?.times[0] ?? null : null); // earliest time by default
  const pickDay = (when ? slots.find((d) => d.times.includes(when))?.day : null) ?? slots[0]?.day;
  const needTime = mode === "later" && !when;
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
  const hardBlock = busy || (!asapOk && !canSchedule) || needTime || shortBy > 0 || needPin || outside || noWayToGetIt;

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
        items: lines.map((l) => ({ itemId: l.item.id, variantId: l.variantId, qty: l.qty, note: l.note?.trim() || null })),
        scheduledFor: mode === "later" ? when : null,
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
  const showChoice = shop.pickupEnabled && shop.deliveryEnabled;

  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet checkout" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <div><h2>Checkout</h2><small className="muted">{shop.name}</small></div>
          <button className="icon-btn" aria-label="Back to menu" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="co-body">
          <div className="co-section">
            {lines.map((l) => (
              <CartLineRow key={keyOf(l.item.id, l.variantId)} line={l} currency={currency} onChange={onChange} onNote={onNote} />
            ))}
            <button className="btn small subtle" style={{ marginTop: 6, paddingLeft: 0 }} onClick={onClose}><Icon name="plus" size={16} /> Add more items</button>
          </div>

          {showChoice && (
            <div className="choice-grid">
              <button className={`choice ${fulfilment === "pickup" ? "on" : ""}`} onClick={() => onDraft({ fulfilment: "pickup" })}>
                <Icon name="store" /><span><strong>Pickup</strong><small>Collect from the shop</small></span>
              </button>
              <button className={`choice ${fulfilment === "delivery" ? "on" : ""}`} disabled={!deliveryOn} onClick={() => onDraft({ fulfilment: "delivery" })}>
                <Icon name="scooter" /><span><strong>Delivery</strong><small>{deliveryOn ? "To your address" : "Paused right now"}</small></span>
              </button>
            </div>
          )}
          {shop.deliveryPausedText && shop.deliveryEnabled && <div className="banner info" style={{ margin: 0 }}><Icon name="pause" />{shop.deliveryPausedText}.</div>}

          {(canSchedule || leadHours > 0) && (
            <div className="co-section">
              <h4><Icon name="calendar" size={14} /> When do you want it?</h4>
              <div className="choice-grid">
                <button className={`choice ${mode === "asap" ? "on" : ""}`} disabled={!asapOk} onClick={() => onDraft({ when: "" })}>
                  <Icon name="clock" /><span><strong>As soon as possible</strong><small>{!shop.isOpen ? "Shop is closed now" : leadHours > 0 ? `Needs ${leadHours} h notice` : `About ${minutesRange(etaMinutes)}`}</small></span>
                </button>
                <button className={`choice ${mode === "later" ? "on" : ""}`} disabled={!canSchedule} onClick={() => onDraft({ when: when ?? slots[0]?.times[0] ?? "" })}>
                  <Icon name="calendar" /><span><strong>Schedule</strong><small>{canSchedule ? "Pick a date & time" : "Not available"}</small></span>
                </button>
              </div>
              {mode === "later" && canSchedule && (
                <>
                  <div className="day-chips" role="listbox" aria-label="Day">
                    {slots.map((d) => (
                      <button key={d.day} className={`day-chip ${pickDay === d.day ? "on" : ""}`} onClick={() => onDraft({ when: d.times[0] })}>
                        <small>{dayLabel(d.day)}</small><strong>{new Date(`${d.day}T12:00:00`).getDate()}</strong>
                      </button>
                    ))}
                  </div>
                  <label htmlFor="f-time">Time</label>
                  <select id="f-time" value={when ?? ""} onChange={(e) => onDraft({ when: e.target.value })}>
                    {!when && <option value="">Choose a time</option>}
                    {slots.find((d) => d.day === pickDay)?.times.map((t) => (
                      <option key={t} value={t}>{new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</option>
                    ))}
                  </select>
                </>
              )}
              {leadHours > 0 && <p className="hint">Some items in your cart need {leadHours} hours' notice.</p>}
              {!asapOk && !canSchedule && <div className="notice" style={{ marginBottom: 0 }}><Icon name="info" />No times available for these items right now. Please contact the shop.</div>}
            </div>
          )}

          <div className="co-section">
            <h4><Icon name="users" size={14} /> Your details</h4>
            <label htmlFor="f-name">Name</label>
            <input id="f-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Anu" autoComplete="name" maxLength={80} />
            {fieldError("name")}
            <label htmlFor="f-phone">WhatsApp number</label>
            <input id="f-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={currency === "INR" ? "e.g. 98765 43210" : "e.g. 971 50 123 4567"} inputMode="tel" autoComplete="tel" />
            {fieldError("phone")}
            <p className="hint">Order updates come on WhatsApp.</p>
          </div>

          {fulfilment === "delivery" && deliveryOn && (
            <div className="co-section">
              <h4><Icon name="pin" size={14} /> Delivery address</h4>
              <MapPicker value={point} onChange={pickPoint} shop={shopPoint} radiusKm={shop.deliveryRadiusKm} height={200} />
              {outside && <div className="error"><Icon name="alert" />Sorry, we deliver only within {shop.deliveryRadiusKm} km. This spot is about {km} km away.{shop.pickupEnabled ? " Choose pickup or another address." : ""}</div>}
              <label htmlFor="f-address">House / flat no., street, landmark</label>
              <textarea id="f-address" value={address} onChange={(e) => { addressTouched.current = true; setAddress(e.target.value); }} placeholder="e.g. 12B, Rose Villa, near St. Mary's church" maxLength={300} />
              {fieldError("address")}
            </div>
          )}

          {(shop.upiEnabled || shop.cashEnabled) && (
            <div>
              <div className="choice-grid">
                {shop.upiEnabled && (
                  <button className={`choice ${payment === "upi" ? "on" : ""}`} onClick={() => onDraft({ payment: "upi" })}>
                    <Icon name="upi" /><span><strong>UPI</strong><small>GPay, PhonePe, Paytm</small></span>
                  </button>
                )}
                {shop.cashEnabled && (
                  <button className={`choice ${payment === "cash" ? "on" : ""}`} onClick={() => onDraft({ payment: "cash" })}>
                    <Icon name="cash" /><span><strong>Cash</strong><small>{fulfilment === "delivery" ? "Pay on delivery" : "Pay at pickup"}</small></span>
                  </button>
                )}
              </div>
              {payment === "upi" && <p className="hint">You'll get a Pay button and QR code after placing the order. The money goes straight to the shop.</p>}
            </div>
          )}

          <div className="co-section">
            <h4><Icon name="note" size={14} /> Note for the shop</h4>
            <input id="f-note" value={note} onChange={(e) => onDraft({ note: e.target.value })} placeholder="Less spicy, extra sauce… (optional)" maxLength={300} aria-label="Note for the shop" />
            <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} name="website" />
          </div>

          <div className="co-section">
            <h4><Icon name="receipt" size={14} /> Bill details</h4>
            <div className="bill-row"><span>Item total</span><span className="tabular">{money(subtotal, currency)}</span></div>
            {fulfilment === "delivery" && (
              <div className="bill-row"><span>Delivery fee{km != null ? ` · ${km} km` : ""}</span><span className="tabular">{needPin ? "Set location" : fee ? money(fee, currency) : "Free"}</span></div>
            )}
            <div className="bill-row total"><span>To pay</span><span className="tabular">{money(total, currency)}</span></div>
            {!outside && !needPin && !noWayToGetIt && mode === "later" && when && (
              <p className="eta-line"><Icon name="calendar" size={16} />{fulfilment === "delivery" ? "Delivery" : "Pickup"} on {whenText(when)}</p>
            )}
            {!outside && !needPin && !noWayToGetIt && mode === "asap" && (
              <p className="eta-line"><Icon name="clock" size={16} />{fulfilment === "delivery" ? `Arrives in ${minutesRange(etaMinutes)}` : `Ready for pickup in ${minutesRange(etaMinutes)}`}{shop.busy ? " (busy right now)" : ""}</p>
            )}
          </div>

          <label className="switch"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember my details on this phone</label>
          {shortBy > 0 && <div className="notice" style={{ margin: 0 }}><Icon name="info" />Minimum order is {money(shop.minOrder, currency)}. Add {money(shortBy, currency)} more.</div>}
          {!shop.isOpen && !canSchedule && <div className="notice" style={{ margin: 0 }}><Icon name="clock" />{shop.closedMessage ?? "The shop is closed right now"}. Your cart is saved – come back when they open.</div>}
          {needTime && <div className="notice" style={{ margin: 0 }}><Icon name="calendar" />Choose a time for your order.</div>}
          {noWayToGetIt && <div className="notice" style={{ margin: 0 }}><Icon name="pause" />{shop.deliveryPausedText}. Your cart is saved – please try again a little later.</div>}
          {needPin && <div className="notice" style={{ margin: 0 }}><Icon name="pin" />Set your delivery location on the map to see the fee and place the order.</div>}
          {error && <div className="error" role="alert" style={{ margin: 0 }}><Icon name="alert" />{error}</div>}
        </div>
        <div className="co-footer">
          <button className="btn block" disabled={hardBlock} onClick={submit}>
            <span className="tabular">{money(total, currency)}<small style={{ display: "block", fontSize: ".72rem", fontWeight: 500, opacity: .85, textAlign: "left" }}>TOTAL</small></span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>{busy ? "Placing order…" : "Place order"} <Icon name="chevronRight" /></span>
          </button>
          <p className="hint center">{payment === "upi" ? "You'll pay on the next screen." : `Pay ${fulfilment === "delivery" ? "when it arrives" : "when you pick it up"}.`} Confirmation comes on WhatsApp.</p>
        </div>
      </div>
    </div>
  );
}

/** One line in the checkout: name, qty stepper, price and an optional request ("Happy Birthday Anu", "less spicy"). */
function CartLineRow({ line: l, currency, onChange, onNote }: {
  line: CartLine; currency: string;
  onChange: (item: MenuItem, variantId: number | null, delta: number) => void;
  onNote: (item: MenuItem, variantId: number | null, note: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="cart-line-wrap">
      <div className="cart-line">
        <div className="cl-name">
          {l.item.foodType && <span className={`food-mark ${l.item.foodType}`} style={{ marginRight: 6, verticalAlign: -1 }}><i /></span>}
          {lineName(l)}<small>{money(unitPrice(l), currency)} each</small>
        </div>
        <Stepper qty={l.qty} max={l.item.stockQty ?? 99} label={l.item.name} variant="compact outline" onMinus={() => onChange(l.item, l.variantId, -1)} onPlus={() => onChange(l.item, l.variantId, 1)} />
        <div className="cl-price">{money(unitPrice(l) * l.qty, currency)}</div>
      </div>
      {editing ? (
        <input className="line-note" autoFocus value={l.note ?? ""} maxLength={140} placeholder="e.g. Write “Happy Birthday Anu”, less sugar…"
          onChange={(e) => onNote(l.item, l.variantId, e.target.value)} onBlur={() => setEditing(false)} onKeyDown={(e) => e.key === "Enter" && setEditing(false)} aria-label={`Request for ${l.item.name}`} />
      ) : l.note ? (
        <button className="line-note-show link-like" onClick={() => setEditing(true)}><Icon name="note" size={13} /> {l.note} <span className="muted">· Edit</span></button>
      ) : (
        <button className="line-note-add link-like" onClick={() => setEditing(true)}><Icon name="edit" size={13} /> Add request</button>
      )}
    </div>
  );
}

/** "Today", "Tomorrow", "Sat" for a local "YYYY-MM-DD". */
function dayLabel(day: string) {
  const d = new Date(`${day}T12:00:00`);
  const today = new Date(); today.setHours(12, 0, 0, 0);
  const diff = Math.round((d.getTime() - today.getTime()) / 86_400_000);
  return diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : d.toLocaleDateString("en-IN", { weekday: "short" });
}
