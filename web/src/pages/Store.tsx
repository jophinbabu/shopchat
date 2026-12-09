import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, money, type Menu, type MenuItem, deliveryFeeFor, type ShopPublic } from "../api";
import MapPicker from "../components/MapPicker";
import { minutesRange, reverseGeocode, roadKm, travelMinutes, type Point } from "../geo";

type CartKey = string; // `${itemId}:${variantId ?? ""}`
interface CartLine { item: MenuItem; variantId: number | null; qty: number }

const keyOf = (itemId: number, variantId: number | null) => `${itemId}:${variantId ?? ""}`;

/** The customer's details are remembered on their own phone (never sent anywhere until they order). */
const ME_KEY = "shopchat_me";
interface Me { name: string; phone: string; address: string; lat?: number; lng?: number }
function loadMe(): Me {
  try {
    return { name: "", phone: "", address: "", ...JSON.parse(localStorage.getItem(ME_KEY) ?? "{}") };
  } catch {
    return { name: "", phone: "", address: "" };
  }
}
function saveMe(me: Me) {
  try { localStorage.setItem(ME_KEY, JSON.stringify(me)); } catch { /* private mode: ignore */ }
}

export default function Store() {
  const { slug = "demo-shop" } = useParams();
  const navigate = useNavigate();
  const [menu, setMenu] = useState<Menu | null>(null);
  const [error, setError] = useState("");
  const [activeCat, setActiveCat] = useState<number | "all">("all");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<Record<CartKey, CartLine>>({});
  const [checkout, setCheckout] = useState(false);
  const [params, setParams] = useSearchParams();
  const [notice, setNotice] = useState("");

  useEffect(() => {
    api.menu(slug).then(setMenu).catch((e) => setError(e.message));
  }, [slug]);

  // "Order again": /s/<slug>?reorder=<code> fills the cart with that order's items (current prices).
  const reorder = params.get("reorder");
  useEffect(() => {
    if (!menu || !reorder) return;
    api.order(reorder).then((o) => {
      const next: Record<CartKey, CartLine> = {};
      let missing = 0;
      for (const line of o.items) {
        const item = menu.items.find((i) => i.id === line.itemId);
        if (!item || !item.isAvailable) { missing++; continue; }
        const variant = item.variants.find((v) => line.name.endsWith(`(${v.name})`));
        if (item.variants.length && !variant) { missing++; continue; }
        const k = keyOf(item.id, variant?.id ?? null);
        next[k] = { item, variantId: variant?.id ?? null, qty: Math.min(99, (next[k]?.qty ?? 0) + line.qty) };
      }
      setCart(next);
      setNotice(missing ? `Added your last order. ${missing} item(s) are no longer available.` : "Added your last order to the cart.");
      if (Object.keys(next).length) setCheckout(true);
    }).catch(() => setNotice("Couldn't load that order."))
      .finally(() => setParams({}, { replace: true }));
  }, [menu, reorder, setParams]);

  const currency = menu?.shop.currency ?? "INR";

  const lines = Object.values(cart);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const total = lines.reduce((s, l) => s + unitPrice(l) * l.qty, 0);

  function change(item: MenuItem, variantId: number | null, delta: number) {
    setCart((c) => {
      const k = keyOf(item.id, variantId);
      const qty = (c[k]?.qty ?? 0) + delta;
      const next = { ...c };
      if (qty <= 0) delete next[k];
      else next[k] = { item, variantId, qty: Math.min(qty, 99) };
      return next;
    });
  }

  const visible = useMemo(() => {
    if (!menu) return [];
    const q = search.trim().toLowerCase();
    return menu.items.filter(
      (i) => (activeCat === "all" || i.categoryId === activeCat) && (!q || i.name.toLowerCase().includes(q)),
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

  if (error) return <div className="page"><div className="error">{error}</div></div>;
  if (!menu) return <div className="page"><p className="muted center">Loading menu…</p></div>;

  return (
    <>
      <header className="topbar" style={{ background: menu.shop.themeColor || undefined }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          {menu.shop.logoUrl && <img className="logo" src={menu.shop.logoUrl} alt="" />}
          <div>
            <h1>{menu.shop.name}</h1>
            <small>
              {menu.shop.tagline ? `${menu.shop.tagline} · ` : ""}
              {menu.shop.isOpen ? "Open" : "Closed"}
              {menu.shop.openTime && menu.shop.closeTime ? ` · ${menu.shop.openTime}–${menu.shop.closeTime}` : ""}
            </small>
          </div>
        </div>
        {!menu.shop.logoUrl && <span style={{ fontSize: 26 }}>🛍️</span>}
      </header>
      <div className="page">
        {!menu.shop.isOpen && <div className="notice">{menu.shop.closedMessage ?? "We're closed right now"}. You can browse, but ordering is paused.</div>}
        <ShopInfo shop={menu.shop} />
        {notice && <div className="notice">{notice}</div>}
        <div className="spacer" />
        <input placeholder="Search items…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="tabs">
          <button className={`tab ${activeCat === "all" ? "active" : ""}`} onClick={() => setActiveCat("all")}>All</button>
          {menu.categories.map((c) => (
            <button key={c.id} className={`tab ${activeCat === c.id ? "active" : ""}`} onClick={() => setActiveCat(c.id)}>
              {c.name}
            </button>
          ))}
        </div>

        {grouped.length === 0 && <p className="muted center">No items found.</p>}
        {grouped.map((g) => (
          <section key={g.name}>
            <h2 className="section-title">{g.name}</h2>
            {g.items.map((item) => (
              <ItemRow key={item.id} item={item} currency={currency} cart={cart} onChange={change} />
            ))}
          </section>
        ))}
      </div>

      {count > 0 && (
        <div className="cartbar" onClick={() => setCheckout(true)}>
          <span>{count} item{count > 1 ? "s" : ""} · {money(total, currency)}</span>
          <span>View cart →</span>
        </div>
      )}

      {checkout && (
        <Checkout
          slug={slug}
          currency={currency}
          lines={lines}
          subtotal={total}
          shop={menu.shop}
          onChange={change}
          onClose={() => setCheckout(false)}
          onDone={(code) => navigate(`/o/${code}`)}
        />
      )}
    </>
  );
}

const unitPrice = (l: CartLine) => l.item.variants.find((v) => v.id === l.variantId)?.price ?? l.item.price;

function ItemRow({ item, currency, cart, onChange }: {
  item: MenuItem;
  currency: string;
  cart: Record<CartKey, CartLine>;
  onChange: (item: MenuItem, variantId: number | null, delta: number) => void;
}) {
  const options = item.variants.length ? item.variants.map((v) => ({ id: v.id as number | null, label: v.name, price: v.price })) : [{ id: null, label: "", price: item.price }];
  return (
    <div className={`card item ${item.isAvailable ? "" : "off"}`}>
      {item.photoUrl && <img src={item.photoUrl} alt="" />}
      <div className="info">
        <div className="name">{item.name}</div>
        {item.description && <div className="desc">{item.description}</div>}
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
                    <div className="qty">
                      <button onClick={() => onChange(item, o.id, -1)}>−</button>
                      <span>{qty}</span>
                      <button onClick={() => onChange(item, o.id, 1)}>+</button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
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
  return <p className="muted" style={{ fontSize: ".85rem", margin: "8px 0 0" }}>{bits.join(" · ")}</p>;
}

function Checkout({ slug, currency, lines, subtotal, shop, onChange, onClose, onDone }: {
  slug: string;
  currency: string;
  lines: CartLine[];
  subtotal: number;
  shop: ShopPublic;
  onChange: (item: MenuItem, variantId: number | null, delta: number) => void;
  onClose: () => void;
  onDone: (code: string) => void;
}) {
  const me = useMemo(loadMe, []);
  const [name, setName] = useState(me.name);
  const [phone, setPhone] = useState(me.phone);
  const [remember, setRemember] = useState(true);
  const [website, setWebsite] = useState(""); // hidden spam trap
  const [fulfilment, setFulfilment] = useState<"pickup" | "delivery">(shop.pickupEnabled ? "pickup" : "delivery");
  const [payment, setPayment] = useState<"cash" | "upi">(shop.cashEnabled || !shop.upiEnabled ? "cash" : "upi");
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
  async function pickPoint(p: Point) {
    setPoint(p);
    if (!addressTouched.current) {
      const a = await reverseGeocode(p);
      if (a && !addressTouched.current) setAddress(a);
    }
  }
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const order = await api.placeOrder(slug, {
        customerName: name,
        customerPhone: phone,
        fulfilment,
        address: fulfilment === "delivery" ? address : null,
        paymentMethod: payment,
        lat: fulfilment === "delivery" ? point?.lat ?? null : null,
        lng: fulfilment === "delivery" ? point?.lng ?? null : null,
        note,
        items: lines.map((l) => ({ itemId: l.item.id, variantId: l.variantId, qty: l.qty })),
        website,
      });
      if (remember) saveMe({ name, phone, address, ...(point ? { lat: point.lat, lng: point.lng } : {}) });
      else localStorage.removeItem(ME_KEY);
      onDone(order.code);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ marginBottom: 6 }}>
          <h2>Your order</h2>
          <div style={{ textAlign: "right", flex: "0 0 auto" }}>
            <button className="btn small light" onClick={onClose}>Close</button>
          </div>
        </div>
        {lines.map((l) => {
          const v = l.item.variants.find((x) => x.id === l.variantId);
          return (
            <div key={keyOf(l.item.id, l.variantId)} className="row" style={{ padding: "6px 0" }}>
              <div>
                {l.item.name}{v ? ` (${v.name})` : ""}
                <div className="muted" style={{ fontSize: ".85rem" }}>{money(unitPrice(l) * l.qty, currency)}</div>
              </div>
              <div className="qty" style={{ flex: "0 0 auto" }}>
                <button onClick={() => onChange(l.item, l.variantId, -1)}>−</button>
                <span>{l.qty}</span>
                <button onClick={() => onChange(l.item, l.variantId, 1)}>+</button>
              </div>
            </div>
          );
        })}
        <div className="row" style={{ borderTop: "1px solid var(--line)", paddingTop: 10, marginTop: 6 }}>
          <span>Items</span>
          <span style={{ textAlign: "right" }}>{money(subtotal, currency)}</span>
        </div>
        {fulfilment === "delivery" && (
          <div className="row">
            <span>Delivery fee{km != null ? <span className="muted"> · {km} km</span> : null}</span>
            <span style={{ textAlign: "right" }}>{fee ? money(fee, currency) : "Free"}</span>
          </div>
        )}
        <div className="row" style={{ fontWeight: 700 }}>
          <span>Total</span>
          <span style={{ textAlign: "right" }}>{money(total, currency)}</span>
        </div>

        <label>Your name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Anu" />
        <label>WhatsApp number</label>
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="e.g. 98765 43210" inputMode="tel" />
        <label>Pickup or delivery</label>
        <div className="seg">
          {shop.pickupEnabled && (
            <button className={fulfilment === "pickup" ? "on" : ""} onClick={() => setFulfilment("pickup")}>🏪 Pickup</button>
          )}
          {shop.deliveryEnabled && (
            <button className={fulfilment === "delivery" ? "on" : ""} onClick={() => setFulfilment("delivery")}>
              🛵 Delivery{shop.deliveryFee > 0 ? ` (+${money(shop.deliveryFee, currency)})` : ""}
            </button>
          )}
        </div>
        {fulfilment === "delivery" && (
          <>
            <label>Delivery location {shop.needsLocation ? "" : "(optional, helps the delivery person)"}</label>
            <MapPicker value={point} onChange={pickPoint} shop={shopPoint} radiusKm={shop.deliveryRadiusKm} height={220} />
            {outside && <div className="error">Sorry, we deliver only within {shop.deliveryRadiusKm} km. This spot is about {km} km away. Choose pickup or another address.</div>}
            <label>Address details</label>
            <textarea value={address} onChange={(e) => { addressTouched.current = true; setAddress(e.target.value); }} placeholder="House / flat no., street, landmark" />
          </>
        )}
        {!outside && (fulfilment === "pickup" || point || !shop.needsLocation) && (
          <p className="eta-line">⏱️ {fulfilment === "delivery" ? `Arrives in ${minutesRange(etaMinutes)}` : `Ready for pickup in ${minutesRange(etaMinutes)}`}</p>
        )}
        {(shop.upiEnabled || shop.cashEnabled) && (
          <>
            <label>Payment</label>
            <div className="seg">
              {shop.upiEnabled && <button className={payment === "upi" ? "on" : ""} onClick={() => setPayment("upi")}>📱 UPI (GPay, PhonePe, Paytm)</button>}
              {shop.cashEnabled && (
                <button className={payment === "cash" ? "on" : ""} onClick={() => setPayment("cash")}>
                  💵 Cash {fulfilment === "delivery" ? "on delivery" : "at pickup"}
                </button>
              )}
            </div>
            {payment === "upi" && <small className="muted">After placing the order you'll get a Pay button and QR code. The money goes straight to the shop.</small>}
          </>
        )}
        <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} name="website" />
        <label className="switch" style={{ marginTop: 8 }}><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember my details on this phone</label>
        <label>Note for the shop (optional)</label>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Less spicy, extra sauce…" />

        {!shop.isOpen && <div className="notice">{shop.closedMessage ?? "The shop is closed right now"}</div>}
        {shortBy > 0 && <div className="notice">Minimum order is {money(shop.minOrder, currency)}. Add {money(shortBy, currency)} more.</div>}
        {error && <div className="error">{error}</div>}
        <div className="spacer" />
        {needPin && <div className="notice">Set your delivery location on the map to see the fee and place the order.</div>}
        <button className="btn block" disabled={busy || !shop.isOpen || shortBy > 0 || !name || !phone || needPin || outside} onClick={submit}>
          {busy ? "Placing order…" : `Place order · ${money(total, currency)}`}
        </button>
        <p className="muted center" style={{ fontSize: ".8rem" }}>You'll get the confirmation on WhatsApp.</p>
      </div>
    </div>
  );
}
