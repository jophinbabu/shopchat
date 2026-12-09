import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { activeShopId, admin, auth, money, SHOP_KEY, type MyShop, type AdminItem, type AdminOrder, type DraftItem, type Shop, whenText } from "../api";
import { Categories, Customers, Delivery, Login, Poster, Reports, RiderPicker, WhatsAppTemplates, printSlip } from "./AdminExtras";
import MapPicker from "../components/MapPicker";
import Onboarding from "../components/Onboarding";
import Icon, { type IconName } from "../components/Icon";
import { directionsUrl } from "../geo";
import type { Rider } from "../api";

const TOKEN_KEY = "shopchat_admin_token";
type Tab = "orders" | "delivery" | "reports" | "items" | "categories" | "customers" | "poster" | "import" | "settings";
const NAV: { group: string; tabs: { id: Tab; label: string; icon: IconName }[] }[] = [
  { group: "Operate", tabs: [{ id: "orders", label: "Orders", icon: "receipt" }, { id: "delivery", label: "Delivery staff", icon: "scooter" }, { id: "reports", label: "Reports", icon: "chart" }] },
  { group: "Menu", tabs: [{ id: "items", label: "Items", icon: "box" }, { id: "categories", label: "Categories", icon: "tag" }, { id: "import", label: "Import from photo", icon: "camera" }] },
  { group: "Grow", tabs: [{ id: "customers", label: "Customers", icon: "users" }, { id: "poster", label: "QR poster", icon: "qr" }] },
  { group: "Shop", tabs: [{ id: "settings", label: "Settings", icon: "settings" }] },
];
const TITLES: Record<Tab, string> = { orders: "Orders", delivery: "Delivery staff", reports: "Reports", items: "Items", categories: "Categories", customers: "Customers", poster: "QR poster", import: "Import menu from a photo", settings: "Settings" };

export default function Admin() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) ?? "");
  const [shop, setShop] = useState<Shop | null>(null);
  const [tab, setTab] = useState<Tab>("orders");
  const [error, setError] = useState("");
  const [unseen, setUnseen] = useState(0);
  const [toast, setToast] = useState("");
  const [busyOpen, setBusyOpen] = useState(false);
  const [myShops, setMyShops] = useState<MyShop[]>([]);
  const client = useMemo(() => admin(token), [token]);
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const onNewOrder = useCallback((code: string, text?: string) => {
    setToast(text ?? `New order #${code}`);
    window.setTimeout(() => setToast(""), 8000);
    if (tabRef.current !== "orders") setUnseen((n) => n + 1);
  }, []);
  useEffect(() => { if (tab === "orders") setUnseen(0); }, [tab]);

  useEffect(() => {
    if (!token) return;
    const load = (retry: boolean): Promise<void> => client
      .shop()
      .then((s) => { setShop(s); setError(""); localStorage.setItem(TOKEN_KEY, token); client.myShops().then(setMyShops).catch(() => {}); })
      .catch((e) => {
        setShop(null);
        // a remembered shop this login can't open any more: go back to the login's own shop
        if (retry && activeShopId()) { localStorage.removeItem(SHOP_KEY); return load(false); }
        setError(/log in/i.test(e.message) ? "" : e.message);
      });
    load(true);
  }, [client, token]);

  // busy / paused modes end on their own: refresh the header when they expire
  const now = useNow(30_000);
  if (!shop) return <Login error={error} onLogin={setToken} />;
  const busyLeft = shop.busyExtraMinutes > 0 && shop.busyUntil && new Date(shop.busyUntil).getTime() > now ? new Date(shop.busyUntil) : null;
  const pausedUntil = shop.deliveryPausedUntil && new Date(shop.deliveryPausedUntil).getTime() > now ? new Date(shop.deliveryPausedUntil) : null;
  const theme = { ["--brand" as string]: shop.themeColor || undefined } as React.CSSProperties;
  const logout = () => { auth.logout(token); localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(SHOP_KEY); setToken(""); setShop(null); };
  const switchShop = (id: number) => { localStorage.setItem(SHOP_KEY, String(id)); location.reload(); };
  if (!shop.onboardedAt && !shop.isPlatform) {
    return <Onboarding client={client} shop={shop} onShop={setShop} onDone={(t) => { if (t) setTab(t as Tab); }} />;
  }
  const navButton = (t: { id: Tab; label: string; icon: IconName }) => (
    <button key={t.id} className={`nav-item ${tab === t.id ? "active" : ""}`} onClick={() => setTab(t.id)}>
      <Icon name={t.icon} />{t.label}{t.id === "orders" && unseen > 0 && <span className="nav-badge">{unseen}</span>}
    </button>
  );

  return (
    <div className="app-shell" style={theme}>
      <aside className="sidebar no-print">
        <div className="brand">
          {shop.logoUrl ? <img src={shop.logoUrl} alt="" style={{ width: 32, height: 32, borderRadius: 9, objectFit: "cover" }} /> : <span className="brand-mark">{shop.name.slice(0, 1)}</span>}
          <div style={{ minWidth: 0 }}><strong>{shop.name}</strong><small>ShopChat</small></div>
        </div>
        {myShops.length > 1 && (
          <div className="shop-switch">
            <select aria-label="Switch shop" value={shop.id} onChange={(e) => switchShop(Number(e.target.value))}>
              {myShops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        )}
        {NAV.map((g) => (
          <div key={g.group}>
            <div className="nav-group">{g.group}</div>
            {g.tabs.map(navButton)}
          </div>
        ))}
        <div className="nav-foot">
          {shop.isPlatform && <a className="nav-item" href="/platform" style={{ textDecoration: "none" }}><Icon name="users" />All shops (team)</a>}
          <a className="nav-item" href={`/s/${shop.slug}`} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}><Icon name="external" />View store</a>
          <button className="nav-item" onClick={logout}><Icon name="logout" />Log out</button>
        </div>
      </aside>
      <div className="main">
        <nav className="mobile-nav no-print">{NAV.flatMap((g) => g.tabs).map(navButton)}</nav>
        <header className="app-header no-print">
          <div>
            <h1>{TITLES[tab]}</h1>
            <div className="sub"><Icon name="store" size={14} />{shop.name} · <a href={`/s/${shop.slug}`} target="_blank" rel="noreferrer">{location.host}/s/{shop.slug}</a></div>
          </div>
          <div className="actions">
            {busyLeft && <span className="busy-pill"><Icon name="zap" size={14} />+{shop.busyExtraMinutes} min · until {clock(busyLeft)}</span>}
            {pausedUntil && <span className="busy-pill"><Icon name="pause" size={14} />Delivery paused · until {clock(pausedUntil)}</span>}
            <button className="btn small light" onClick={() => setBusyOpen(true)}><Icon name="zap" size={16} />Busy mode</button>
            <button className={`status-toggle ${shop.isOpen ? "open" : "closed"}`} title={shop.isOpen ? "Click to stop taking orders" : "Click to start taking orders"}
              onClick={async () => {
                if (shop.isOpen && !confirm("Stop taking orders now? Customers will see the shop as closed.")) return;
                try { setShop(await client.updateShop({ isOpen: !shop.isOpen })); } catch (e: any) { setToast(e.message); }
              }}>
              <i className={`open-dot ${shop.isOpen ? "" : "closed"}`} />{shop.isOpen ? "Accepting orders" : "Closed"}
            </button>
            <button className="icon-btn mobile-only" title="Log out" aria-label="Log out" onClick={logout}><Icon name="logout" /></button>
          </div>
        </header>
        <main className="content">
          {/* Orders stays mounted so alerts keep working while another tab is open */}
          <div style={{ display: tab === "orders" ? "block" : "none" }}>
            <Orders client={client} token={token} shop={shop} onNewOrder={onNewOrder} />
          </div>
          {tab === "delivery" && <Delivery client={client} />}
          {tab === "reports" && <Reports client={client} currency={shop.currency} />}
          {tab === "items" && <Items client={client} currency={shop.currency} />}
          {tab === "categories" && <Categories client={client} />}
          {tab === "customers" && <Customers client={client} currency={shop.currency} />}
          {tab === "poster" && <Poster shop={shop} />}
          {tab === "import" && <ImportMenu client={client} onDone={() => setTab("items")} />}
          {tab === "settings" && <Settings client={client} shop={shop} onSaved={setShop} />}
        </main>
      </div>
      {toast && <div className="toast" onClick={() => { setTab("orders"); setToast(""); }}><Icon name="bell" />{toast}</div>}
      {busyOpen && <BusyMenu client={client} shop={shop} busyLeft={busyLeft} pausedUntil={pausedUntil} onSaved={setShop} onClose={() => setBusyOpen(false)} />}
    </div>
  );
}

const clock = (d: Date) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function useNow(every: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), every); return () => clearInterval(t); }, [every]);
  return now;
}

/** One-tap busy controls: add prep time for a while, or pause delivery for an hour. */
function BusyMenu({ client, shop, busyLeft, pausedUntil, onSaved, onClose }: {
  client: Client; shop: Shop; busyLeft: Date | null; pausedUntil: Date | null; onSaved: (s: Shop) => void; onClose: () => void;
}) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  async function run(fn: () => Promise<Shop>) {
    setSaving(true); setError("");
    try { onSaved(await fn()); onClose(); } catch (e: any) { setError(e.message); } finally { setSaving(false); }
  }
  const opt = (on: boolean, icon: IconName, title: string, sub: string, fn: () => Promise<Shop>) => (
    <button className={`opt ${on ? "on" : ""}`} disabled={saving} onClick={() => run(fn)}>
      <span className="o-icon"><Icon name={icon} /></span><span style={{ flex: 1 }}><strong>{title}</strong><small>{sub}</small></span>{on && <Icon name="check" />}
    </button>
  );
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet busy-menu" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2>Busy mode</h2><button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button></div>
        <p className="muted" style={{ marginTop: 0 }}>Customers see a "busy" notice and a later ready time. It switches off by itself after 2 hours.</p>
        <h4>Kitchen is busy</h4>
        {[15, 30, 45].map((m) => opt(busyLeft != null && shop.busyExtraMinutes === m, "zap", `We're busy – add ${m} min`, `Ready time becomes about ${shop.prepMinutes + m} min`, () => client.setBusy(m, 120)))}
        {busyLeft && opt(false, "check", "Back to normal", `Prep time ${shop.prepMinutes} min`, () => client.setBusy(0))}
        {shop.deliveryEnabled && (
          <>
            <h4>Delivery</h4>
            {opt(false, "pause", "Pause delivery for 1 hour", shop.pickupEnabled ? "Pickup orders still come in" : "No orders can be placed meanwhile", () => client.pauseDelivery(60))}
            {opt(false, "pause", "Pause delivery for 2 hours", "Useful when your rider is out", () => client.pauseDelivery(120))}
            {pausedUntil && opt(false, "scooter", "Resume delivery now", `Paused until ${clock(pausedUntil)}`, () => client.pauseDelivery(null))}
          </>
        )}
        {error && <div className="error"><Icon name="alert" />{error}</div>}
      </div>
    </div>
  );
}

type Client = ReturnType<typeof admin>;

// ---------------- Orders ----------------
const NEXT: Record<string, { status: string; label: string }[]> = {
  new: [{ status: "accepted", label: "Accept" }, { status: "cancelled", label: "Reject" }],
  accepted: [{ status: "ready", label: "Mark ready" }, { status: "cancelled", label: "Cancel" }],
  ready: [{ status: "completed", label: "Complete" }],
  out_for_delivery: [{ status: "completed", label: "Delivered" }],
  completed: [],
  cancelled: [],
};
/** Delivery orders go ready -> out for delivery -> delivered. */
const nextActions = (o: AdminOrder) =>
  o.fulfilment === "delivery" && o.status === "ready" ? [{ status: "out_for_delivery", label: "Send out" }] : NEXT[o.status] ?? [];
const STATUS_LABEL: Record<string, string> = { new: "New", accepted: "Preparing", ready: "Ready", out_for_delivery: "On the way", completed: "Completed", cancelled: "Cancelled" };
const STATUS_BADGE: Record<string, string> = { new: "blue", accepted: "amber", ready: "green", out_for_delivery: "purple", completed: "", cancelled: "red" };
const OPEN = ["new", "accepted", "ready", "out_for_delivery"];

// ---- new-order alert helpers ----
let audioCtx: AudioContext | null = null;
function beep() {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  [0, 0.25, 0.5].forEach((d, i) => {
    const osc = audioCtx!.createOscillator();
    const gain = audioCtx!.createGain();
    osc.frequency.value = i === 2 ? 1175 : 880;
    gain.gain.setValueAtTime(0.0001, t + d);
    gain.gain.exponentialRampToValueAtTime(0.4, t + d + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.2);
    osc.connect(gain).connect(audioCtx!.destination);
    osc.start(t + d);
    osc.stop(t + d + 0.22);
  });
}

let titleTimer: number | undefined;
function flashTitle(text: string) {
  const original = "ShopChat";
  window.clearInterval(titleTimer);
  let on = false;
  titleTimer = window.setInterval(() => { document.title = (on = !on) ? text : original; }, 1000);
  const stop = () => { window.clearInterval(titleTimer); document.title = original; window.removeEventListener("focus", stop); };
  if (document.hasFocus()) window.setTimeout(stop, 6000);
  window.addEventListener("focus", stop);
}

function Orders({ client, token, shop, onNewOrder }: { client: Client; token: string; shop: Shop; onNewOrder: (code: string, text?: string) => void }) {
  const currency = shop.currency;
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [filter, setFilter] = useState<"open" | "later" | "all">("open");
  const [error, setError] = useState("");
  const [live, setLive] = useState(false);
  const [alertsOn, setAlertsOn] = useState(false);
  const alertsRef = useRef(false);
  alertsRef.current = alertsOn;
  const newOrderRef = useRef(onNewOrder);
  newOrderRef.current = onNewOrder;

  const load = useCallback(() => client.orders().then(setOrders).catch((e) => setError(e.message)), [client]);

  // Live updates: the server pushes an event the moment an order is placed or changed.
  useEffect(() => {
    load();
    const es = new EventSource(`/api/admin/events?token=${encodeURIComponent(token)}&shop=${encodeURIComponent(activeShopId())}`);
    es.onopen = () => setLive(true);
    es.onerror = () => setLive(false); // the browser reconnects on its own
    es.addEventListener("order", (msg) => {
      const e = JSON.parse((msg as MessageEvent).data) as { type: string; code: string };
      load();
      if (e.type === "payment.claimed") {
        newOrderRef.current(e.code, `#${e.code}: customer says paid by UPI – check your UPI app`);
        if (alertsRef.current) beep();
        return;
      }
      if (e.type === "order.cancelled") {
        newOrderRef.current(e.code, `Order #${e.code} was cancelled by the customer`);
        if (alertsRef.current) beep();
        return;
      }
      if (e.type !== "order.created") return;
      flashTitle(`New order #${e.code}`);
      newOrderRef.current(e.code);
      if (alertsRef.current) {
        beep();
        if ("Notification" in window && Notification.permission === "granted" && !document.hasFocus()) {
          new Notification("New order", { body: `Order #${e.code} just came in`, tag: e.code });
        }
      }
    });
    const t = setInterval(load, 30000); // safety net if the live connection drops
    return () => { es.close(); clearInterval(t); };
  }, [load, token]);

  async function enableAlerts() {
    if (alertsOn) return setAlertsOn(false);
    // Browsers only allow sound after a click, so the owner switches it on once.
    audioCtx ??= new AudioContext();
    await audioCtx.resume();
    beep();
    if ("Notification" in window && Notification.permission === "default") await Notification.requestPermission();
    setAlertsOn(true);
  }

  const [riders, setRiders] = useState<Rider[]>([]);
  const [dispatching, setDispatching] = useState<AdminOrder | null>(null);
  useEffect(() => { client.riders().then(setRiders).catch(() => {}); }, [client]);
  const shopPoint = shop.lat != null && shop.lng != null ? { lat: shop.lat, lng: shop.lng } : null;

  async function update(id: number, body: { status?: string; paymentStatus?: string; riderId?: number | null }) {
    try {
      const updated = await client.updateOrder(id, body);
      setOrders((list) => list.map((o) => (o.id === id ? updated : o)));
    } catch (e: any) {
      setError(e.message);
    }
  }

  const isLater = (o: AdminOrder) => OPEN.includes(o.status) && !!o.scheduledFor && new Date(o.scheduledFor).getTime() > Date.now() + 2 * 3600_000;
  const laterCount = orders.filter(isLater).length;
  const openCount = orders.filter((o) => OPEN.includes(o.status) && !isLater(o)).length;
  const shown = (filter === "later" ? orders.filter(isLater).sort((a, b) => +new Date(a.scheduledFor!) - +new Date(b.scheduledFor!))
    : orders.filter((o) => filter === "all" || (OPEN.includes(o.status) && !isLater(o))));
  const today = orders.filter((o) => new Date(o.createdAt).toDateString() === new Date().toDateString() && o.status !== "cancelled");
  const claimed = orders.filter((o) => o.paymentStatus === "claimed").length;


  return (
    <>
      <div className="stats">
        <div className="stat"><span>Open orders</span><strong>{openCount}</strong></div>
        <div className="stat"><span>Today's orders</span><strong>{today.length}</strong></div>
        <div className="stat"><span>Today's sales</span><strong>{money(today.reduce((s, o) => s + o.total, 0), currency)}</strong></div>
        <div className="stat"><span>Payments to check</span><strong style={{ color: claimed ? "var(--warn)" : undefined }}>{claimed}</strong></div>
      </div>
      <div className="toolbar">
        <div className="seg pills">
          <button className={filter === "open" ? "on" : ""} onClick={() => setFilter("open")}>Open · {openCount}</button>
          <button className={filter === "later" ? "on" : ""} onClick={() => setFilter("later")}>Pre-orders{laterCount ? ` · ${laterCount}` : ""}</button>
          <button className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}>All orders</button>
        </div>
        <span className="grow" />
        <span className={`live ${live ? "" : "off"}`} title={live ? "New orders appear instantly" : "Reconnecting… (checking every 30 s)"}><i />{live ? "Live" : "Reconnecting"}</span>
        <button className={`btn small ${alertsOn ? "" : "light"}`} onClick={enableAlerts} title="Sound + pop-up when a new order arrives">
          <Icon name={alertsOn ? "bell" : "bellOff"} size={16} />{alertsOn ? "Sound on" : "Turn on sound"}
        </button>
        <button className="btn small light" onClick={load}><Icon name="refresh" size={16} />Refresh</button>
      </div>
      {error && <div className="error"><Icon name="alert" />{error}</div>}
      {shown.length === 0 && (
        <div className="card empty">
          <Icon name="receipt" size={32} />
          <strong>No {filter === "open" ? "open " : ""}orders right now</strong>
          New orders appear here instantly. Share your store link on WhatsApp to get the next one.
        </div>
      )}
      <div className="grid">
        {shown.map((o) => {
          const badge = o.status === "cancelled" && o.cancelledBy === "customer" ? "Cancelled by customer" : STATUS_LABEL[o.status] ?? o.status;
          return (
            <div key={o.id} className={`card order-card ${o.status === "new" ? "is-new" : ""}`}>
              <div className="oc-head">
                <h3>#{o.code}</h3>
                <span className="time">{new Date(o.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}{new Date(o.createdAt).toDateString() !== new Date().toDateString() ? ` · ${new Date(o.createdAt).toLocaleDateString([], { day: "numeric", month: "short" })}` : ""}</span>
                <span className={`badge dot ${STATUS_BADGE[o.status]}`}>{badge}</span>
              </div>
              {o.scheduledFor && o.status !== "cancelled" && (
                <div className="oc-when"><Icon name="calendar" size={15} />For <strong>{whenText(o.scheduledFor)}</strong></div>
              )}
              <div className="oc-cust">
                <strong>{o.customerName}</strong>
                <a href={`https://wa.me/${o.customerPhone}`} target="_blank" rel="noreferrer"><Icon name="message" size={14} />+{o.customerPhone}</a>
              </div>
              <ul className="oc-items">
                {o.items.map((i) => <li key={i.id}><span><b>{i.qty}×</b>{i.name}{i.note && <em className="item-note">“{i.note}”</em>}</span><span className="muted tabular">{money(i.qty * i.unitPrice, currency)}</span></li>)}
              </ul>
              <div className="oc-meta">
                <div>
                  <Icon name={o.fulfilment === "delivery" ? "scooter" : "store"} size={16} />
                  <span>{o.fulfilment === "delivery" ? <>Delivery{o.address ? ` · ${o.address}` : ""}</> : "Pickup"}</span>
                </div>
                {o.fulfilment === "delivery" && (
                  <div>
                    <Icon name="pin" size={16} />
                    <span>
                      {o.lat != null && o.lng != null ? <>{o.distanceKm != null ? `${o.distanceKm} km · ` : ""}<a href={directionsUrl({ lat: o.lat, lng: o.lng }, shopPoint)} target="_blank" rel="noreferrer">Directions</a></> : <span className="muted">No map pin – ask the customer for their location</span>}
                      {o.rider && <> · {o.rider.name}{o.rider.vehicleNumber ? ` (${o.rider.vehicleNumber})` : ""}</>}
                    </span>
                  </div>
                )}
                <div>
                  <Icon name={o.paymentMethod === "upi" ? "upi" : "cash"} size={16} />
                  <span style={{ flex: 1 }}>{o.paymentMethod === "upi" ? "UPI" : `Cash ${o.fulfilment === "delivery" ? "on delivery" : "at pickup"}`}{" "}
                    <span className={`badge ${o.paymentStatus === "paid" ? "green" : o.paymentStatus === "claimed" ? "amber" : ""}`}>{o.paymentStatus === "paid" ? "Paid" : o.paymentStatus === "claimed" ? "Customer says paid" : "Unpaid"}</span>
                  </span>
                  <span className="oc-total tabular">{money(o.total, currency)}</span>
                </div>
              </div>
              {o.paymentStatus === "claimed" && (
                <div className="pay-check">Check your UPI app for <strong>{money(o.total, currency)}</strong> with reference <strong>{o.paymentRef}</strong>, then confirm.</div>
              )}
              {o.note && <div className="notice"><Icon name="note" />{o.note}</div>}
              {o.status === "cancelled" && o.cancelledBy === "customer" && o.paymentStatus !== "unpaid" && o.paymentMethod === "upi" && (
                <div className="notice"><Icon name="info" />The customer may have paid by UPI – refund them if the money arrived.</div>
              )}
              <div className="oc-actions">
                <button className="btn small light" onClick={() => printSlip(o, shop, shopPoint)} title="Print order slip"><Icon name="printer" size={16} /></button>
                {o.paymentStatus === "claimed" ? (
                  <>
                    <button className="btn small" onClick={() => update(o.id, { paymentStatus: "paid" })}><Icon name="check" size={16} />Received</button>
                    <button className="btn small danger" onClick={() => { if (confirm("Tell the customer the payment was not found?")) update(o.id, { paymentStatus: "unpaid" }); }}>Not received</button>
                  </>
                ) : o.status !== "cancelled" && (
                  <button className="btn small light" onClick={() => update(o.id, { paymentStatus: o.paymentStatus === "paid" ? "unpaid" : "paid" })}>
                    {o.paymentStatus === "paid" ? "Mark unpaid" : "Mark paid"}
                  </button>
                )}
                <div className="primary-actions">
                  {nextActions(o).map((n) => (
                    <button key={n.status} className={`btn small ${n.status === "cancelled" ? "danger" : ""}`}
                      onClick={() => {
                        if (n.status === "cancelled" && !confirm(`${n.label} order #${o.code}? The customer is told on WhatsApp.`)) return;
                        if (n.status !== "out_for_delivery") return update(o.id, { status: n.status });
                        client.riders().then(setRiders).catch(() => {}); // pick up staff added since the page loaded
                        setDispatching(o);
                      }}>
                      {n.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {dispatching && (
        <RiderPicker riders={riders.filter((r) => r.isActive)} order={dispatching} onClose={() => setDispatching(null)}
          onPick={async (riderId) => { const o = dispatching; setDispatching(null); await update(o.id, { status: "out_for_delivery", riderId }); }} />
      )}
    </>
  );
}

// ---------------- Items ----------------
interface ItemForm { id?: number; name: string; category: string; description: string; price: string; photoUrl: string; isAvailable: boolean; foodType: "" | "veg" | "nonveg" | "egg"; tags: string[]; stockQty: string; leadHours: string; variants: { name: string; price: string }[] }
const emptyForm: ItemForm = { name: "", category: "", description: "", price: "", photoUrl: "", isAvailable: true, foodType: "", tags: [], stockQty: "", leadHours: "0", variants: [] };
const TAGS: [string, string][] = [["bestseller", "Bestseller"], ["spicy", "Spicy"], ["new", "New"], ["chefs", "Chef's special"]];

function Items({ client, currency }: { client: Client; currency: string }) {
  const [items, setItems] = useState<AdminItem[]>([]);
  const [editing, setEditing] = useState<ItemForm | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  const load = useCallback(() => client.items().then(setItems).catch((e) => setError(e.message)), [client]);
  useEffect(() => { load(); }, [load]);

  async function toggle(i: AdminItem) {
    setItems((list) => list.map((x) => (x.id === i.id ? { ...x, isAvailable: !i.isAvailable } : x)));
    await client.setAvailable(i.id, !i.isAvailable).catch((e) => { setError(e.message); load(); });
  }
  async function remove(i: AdminItem) {
    if (!confirm(`Delete "${i.name}"?`)) return;
    await client.deleteItem(i.id).then(load).catch((e) => setError(e.message));
  }

  const shown = items.filter((i) => i.name.toLowerCase().includes(q.toLowerCase()));
  async function move(i: AdminItem, dir: -1 | 1) {
    // move within the same category, keeping the overall list order
    const same = items.filter((x) => x.categoryId === i.categoryId);
    const k = same.findIndex((x) => x.id === i.id);
    const other = same[k + dir];
    if (!other) return;
    const next = [...items];
    const a = next.findIndex((x) => x.id === i.id), b = next.findIndex((x) => x.id === other.id);
    [next[a], next[b]] = [next[b], next[a]];
    setItems(next);
    await client.orderItems(next.map((x) => x.id)).catch((e) => { setError(e.message); load(); });
  }
  return (
    <>
      <div className="toolbar">
        <div className="search" style={{ width: 280 }}><Icon name="search" /><input placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <span className="muted">{items.length} items · {items.filter((i) => !i.isAvailable).length} out of stock</span>
        <span className="grow" />
        <button className="btn" onClick={() => setEditing({ ...emptyForm })}><Icon name="plus" size={16} />Add item</button>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="card table-card"><div>
        <table>
          <thead><tr><th></th><th>Item</th><th>Category</th><th>Price</th><th>In stock</th><th>Position</th><th></th></tr></thead>
          <tbody>
            {shown.map((i) => (
              <tr key={i.id}>
                <td style={{ width: 56 }}>{i.photoUrl ? <img className="thumb-sm" src={i.photoUrl} alt="" /> : <span className="thumb-sm"><Icon name="box" size={16} /></span>}</td>
                <td>{i.foodType && <span className={`food-mark ${i.foodType}`} style={{ marginRight: 6, verticalAlign: -1 }}><i /></span>}<strong>{i.name}</strong>{i.tags?.length > 0 && <span className="muted" style={{ fontSize: ".78rem" }}> · {i.tags.join(", ")}</span>}{i.description && <div className="muted clamp" style={{ fontSize: ".8rem", maxWidth: 360 }}>{i.description}</div>}</td>
                <td>{i.category ?? <span className="muted">–</span>}</td>
                <td>{i.variants.length ? i.variants.map((v) => `${v.name} ${money(v.price, currency)}`).join(" · ") : money(i.price, currency)}</td>
                <td><label className="switch"><input type="checkbox" checked={i.isAvailable} onChange={() => toggle(i)} /><span className={`badge ${i.isAvailable ? "green" : "red"}`}>{i.isAvailable ? (i.stockQty != null ? `${i.stockQty} left` : "In stock") : "Sold out"}</span></label></td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button className="icon-btn" disabled={!!q} onClick={() => move(i, -1)} aria-label="Move up"><Icon name="up" size={16} /></button>{" "}
                  <button className="icon-btn" disabled={!!q} onClick={() => move(i, 1)} aria-label="Move down"><Icon name="down" size={16} /></button>
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button className="btn small light" onClick={() => setEditing({
                    id: i.id, name: i.name, category: i.category ?? "", description: i.description ?? "", price: String(i.price),
                    photoUrl: i.photoUrl ?? "", isAvailable: i.isAvailable, foodType: i.foodType ?? "", tags: i.tags ?? [], stockQty: i.stockQty == null ? "" : String(i.stockQty), leadHours: String(i.leadHours ?? 0), variants: i.variants.map((v) => ({ name: v.name, price: String(v.price) })),
                  })}><Icon name="edit" size={15} />Edit</button>{" "}
                  <button className="icon-btn" style={{ color: "var(--danger)" }} onClick={() => remove(i)} aria-label={`Delete ${i.name}`}><Icon name="trash" size={16} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {items.length === 0 && <div className="empty"><Icon name="box" size={32} /><strong>No items yet</strong>Add one, or use “Import from photo” with a picture of your menu.</div>}
      </div>
      {editing && <ItemEditor client={client} form={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
  );
}

function ItemEditor({ client, form: initial, onClose, onSaved }: { client: Client; form: ItemForm; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState(initial);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const set = <K extends keyof ItemForm>(k: K, v: ItemForm[K]) => setF((x) => ({ ...x, [k]: v }));

  async function uploadPhoto(file: File | undefined) {
    if (!file) return;
    setError("");
    setUploading(true);
    try {
      const small = await shrinkImage(file);
      set("photoUrl", (await client.uploadPhoto(small)).url);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    setError("");
    const body = {
      name: f.name,
      category: f.category || null,
      description: f.description || null,
      price: Number(f.price || 0),
      photoUrl: f.photoUrl || null,
      isAvailable: f.isAvailable,
      foodType: f.foodType || null,
      tags: f.tags,
      stockQty: f.stockQty === "" ? null : Math.max(0, Math.round(Number(f.stockQty))),
      leadHours: Math.max(0, Math.round(Number(f.leadHours || 0))),
      variants: f.variants.filter((v) => v.name && v.price !== "").map((v) => ({ name: v.name, price: Number(v.price) })),
    };
    try {
      if (f.id) await client.updateItem(f.id, body);
      else await client.createItem(body);
      onSaved();
    } catch (e: any) {
      setError(e.message);
    }
  }

  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2>{f.id ? "Edit item" : "Add item"}</h2><button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button></div>
        <label>Name</label>
        <input value={f.name} onChange={(e) => set("name", e.target.value)} />
        <div className="row">
          <div><label>Category</label><input value={f.category} onChange={(e) => set("category", e.target.value)} placeholder="e.g. Snacks" /></div>
          <div><label>Price {f.variants.length ? "(uses options)" : ""}</label><input type="number" min="0" value={f.price} disabled={f.variants.length > 0} onChange={(e) => set("price", e.target.value)} /></div>
        </div>
        <label>Type</label>
        <div className="seg">
          {([["", "Not shown"], ["veg", "Veg"], ["nonveg", "Non-veg"], ["egg", "Egg"]] as const).map(([v, label]) => (
            <button key={v} className={f.foodType === v ? "on" : ""} onClick={() => set("foodType", v)}>
              {v && <span className={`food-mark ${v}`}><i /></span>}{label}
            </button>
          ))}
        </div>
        <label>Labels</label>
        <div className="tag-pick">
          {TAGS.map(([v, label]) => (
            <label key={v} className={`chip ${f.tags.includes(v) ? "on" : ""}`}>
              <input type="checkbox" checked={f.tags.includes(v)} onChange={(e) => set("tags", e.target.checked ? [...f.tags, v] : f.tags.filter((t) => t !== v))} />{label}
            </label>
          ))}
        </div>
        <div className="row">
          <div><label>Stock count (optional)</label><input type="number" min="0" inputMode="numeric" value={f.stockQty} placeholder="Unlimited" onChange={(e) => set("stockQty", e.target.value)} /></div>
          <div><label>Advance notice</label>
            <select value={f.leadHours} onChange={(e) => set("leadHours", e.target.value)}>
              {[["0", "None"], ["2", "2 hours"], ["4", "4 hours"], ["12", "12 hours"], ["24", "1 day"], ["48", "2 days"], ["72", "3 days"]].concat(["0", "2", "4", "12", "24", "48", "72"].includes(f.leadHours) ? [] : [[f.leadHours, `${f.leadHours} hours`]]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
        </div>
        <p className="hint">Stock: the item turns "Sold out" by itself at 0. Advance notice: for cakes and bulk orders customers must order this far ahead.</p>
        <label>Description (optional)</label>
        <input value={f.description} onChange={(e) => set("description", e.target.value)} />
        <label>Photo (optional)</label>
        <div className="photo-pick">
          {f.photoUrl ? <img src={f.photoUrl} alt="" /> : <div className="photo-empty"><Icon name="camera" size={24} /></div>}
          <div>
            <label className="btn small light" style={{ display: "inline-block", margin: 0 }}>
              {uploading ? "Uploading…" : f.photoUrl ? "Change photo" : "Take / choose photo"}
              <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden disabled={uploading}
                onChange={(e) => { uploadPhoto(e.target.files?.[0]); e.target.value = ""; }} />
            </label>{" "}
            {f.photoUrl && <button className="btn small light" onClick={() => set("photoUrl", "")}>Remove</button>}
            <details style={{ marginTop: 6 }}>
              <summary className="muted" style={{ fontSize: ".8rem", cursor: "pointer" }}>or paste an image link</summary>
              <input value={f.photoUrl} onChange={(e) => set("photoUrl", e.target.value)} placeholder="https://…" />
            </details>
          </div>
        </div>
        <label>Options with their own price (Half/Full, 500g/1kg…)</label>
        {f.variants.map((v, k) => (
          <div key={k} className="row" style={{ marginBottom: 6 }}>
            <input value={v.name} placeholder="Option" onChange={(e) => set("variants", f.variants.map((x, j) => (j === k ? { ...x, name: e.target.value } : x)))} />
            <input type="number" min="0" value={v.price} placeholder="Price" onChange={(e) => set("variants", f.variants.map((x, j) => (j === k ? { ...x, price: e.target.value } : x)))} />
            <button className="btn small light" style={{ flex: "0 0 auto" }} onClick={() => set("variants", f.variants.filter((_, j) => j !== k))} aria-label="Remove"><Icon name="x" size={15} /></button>
          </div>
        ))}
        <button className="btn small ghost" onClick={() => set("variants", [...f.variants, { name: "", price: "" }])}>+ Add option</button>
        <div className="spacer" />
        <label className="switch"><input type="checkbox" checked={f.isAvailable} onChange={(e) => set("isAvailable", e.target.checked)} /> In stock</label>
        {error && <div className="error">{error}</div>}
        <div className="spacer" />
        <div className="row">
          <button className="btn light" onClick={onClose}>Cancel</button>
          <button className="btn" onClick={save} disabled={!f.name}>Save</button>
        </div>
      </div>
    </div>
  );
}

// ---------------- AI menu import ----------------
function ImportMenu({ client, onDone }: { client: Client; onDone: () => void }) {
  const [draft, setDraft] = useState<DraftItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");

  async function read(file: File) {
    setBusy(true);
    setError("");
    setDraft(null);
    setPreview(URL.createObjectURL(file));
    try {
      const { items } = await client.readMenuPhoto(file);
      if (!items.length) setError("Couldn't read any items. Try a clearer, straight photo with good light.");
      setDraft(items);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const edit = (k: number, patch: Partial<DraftItem>) => setDraft((d) => d!.map((x, j) => (j === k ? { ...x, ...patch } : x)));

  async function save() {
    if (!draft?.length) return;
    setBusy(true);
    try {
      const { created } = await client.commitMenu(draft);
      alert(`${created} items added to your menu`);
      onDone();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2 style={{ marginTop: 0, fontSize: "1.1rem" }}>Add items from a menu photo</h2>
      <p className="muted">Take a clear photo of your menu or price board. AI reads the items and prices, you check them, then save. Nothing is saved until you press “Save to menu”.</p>
      <input type="file" accept="image/*" capture="environment" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
      {preview && <img src={preview} alt="menu" style={{ maxWidth: 260, marginTop: 12, borderRadius: 10 }} />}
      {busy && <p className="muted">Reading your menu… (5–20 seconds)</p>}
      {error && <div className="error">{error}</div>}
      {draft && draft.length > 0 && (
        <>
          <h3>Check these {draft.length} items</h3>
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead><tr><th>Name</th><th>Category</th><th>Price / options</th><th></th></tr></thead>
              <tbody>
                {draft.map((it, k) => (
                  <tr key={k}>
                    <td><input value={it.name} onChange={(e) => edit(k, { name: e.target.value })} /></td>
                    <td><input value={it.category ?? ""} onChange={(e) => edit(k, { category: e.target.value })} /></td>
                    <td>
                      {it.variants.length ? (
                        it.variants.map((v, j) => (
                          <div key={j} className="row" style={{ marginBottom: 4 }}>
                            <input value={v.name} onChange={(e) => edit(k, { variants: it.variants.map((x, i) => (i === j ? { ...x, name: e.target.value } : x)) })} />
                            <input type="number" value={v.price} onChange={(e) => edit(k, { variants: it.variants.map((x, i) => (i === j ? { ...x, price: Number(e.target.value) } : x)) })} />
                          </div>
                        ))
                      ) : (
                        <input type="number" value={it.price ?? ""} onChange={(e) => edit(k, { price: e.target.value === "" ? null : Number(e.target.value) })} />
                      )}
                    </td>
                    <td><button className="btn small light" onClick={() => setDraft(draft.filter((_, j) => j !== k))} aria-label="Remove"><Icon name="x" size={15} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="spacer" />
          <button className="btn" disabled={busy} onClick={save}>Save {draft.length} items to menu</button>
        </>
      )}
    </div>
  );
}

// ---------------- Settings ----------------
function Settings({ client, shop, onSaved }: { client: Client; shop: Shop; onSaved: (s: Shop) => void }) {
  const [f, setF] = useState({
    name: shop.name, ownerPhone: shop.ownerPhone, currency: shop.currency, upiId: shop.upiId ?? "", isOpen: shop.isOpen,
    openTime: shop.openTime ?? "", closeTime: shop.closeTime ?? "", timezone: shop.timezone,
    pickupEnabled: shop.pickupEnabled, deliveryEnabled: shop.deliveryEnabled,
    deliveryFee: String(shop.deliveryFee ?? 0), freeDeliveryAbove: shop.freeDeliveryAbove == null ? "" : String(shop.freeDeliveryAbove),
    minOrder: String(shop.minOrder ?? 0),
    logoUrl: shop.logoUrl ?? "", themeColor: shop.themeColor ?? "#075e54", tagline: shop.tagline ?? "", dailySummary: shop.dailySummary,
    cashEnabled: shop.cashEnabled,
    lat: shop.lat, lng: shop.lng, deliveryRadiusKm: shop.deliveryRadiusKm == null ? "" : String(shop.deliveryRadiusKm),
    feePerKm: String(shop.feePerKm ?? 0), prepMinutes: String(shop.prepMinutes ?? 15),
    preorderDays: String(shop.preorderDays ?? 0), closedDates: (shop.closedDates ?? "").split(",").filter(Boolean), holidayNote: shop.holidayNote ?? "",
  });
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState("");
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  async function save() {
    try {
      onSaved(await client.updateShop({
        ...f,
        upiId: f.upiId || null,
        openTime: f.openTime || null,
        closeTime: f.closeTime || null,
        deliveryFee: Number(f.deliveryFee || 0),
        freeDeliveryAbove: f.freeDeliveryAbove === "" ? null : Number(f.freeDeliveryAbove),
        minOrder: Number(f.minOrder || 0),
        lat: f.lat, lng: f.lng,
        deliveryRadiusKm: f.deliveryRadiusKm === "" ? null : Number(f.deliveryRadiusKm),
        feePerKm: Number(f.feePerKm || 0),
        prepMinutes: Math.max(1, Math.round(Number(f.prepMinutes || 15))),
        logoUrl: f.logoUrl || null,
        tagline: f.tagline || null,
        preorderDays: Number(f.preorderDays),
        closedDates: f.closedDates as unknown as string,
        holidayNote: f.holidayNote || null,
      }));
      setMsg("Saved");
    } catch (e: any) {
      setMsg(e.message);
    }
  }
  const timezones = ["Asia/Kolkata", "Asia/Dubai", "Asia/Riyadh", "Asia/Qatar", "Asia/Muscat", "Asia/Kuwait", "Asia/Bahrain"];
  if (!timezones.includes(f.timezone)) timezones.push(f.timezone);
  return (
    <>
    <div className="card settings-card">
      <h3>Shop</h3>
      <label>Shop name</label>
      <input value={f.name} onChange={(e) => set({ name: e.target.value })} />
      <label>Owner WhatsApp number (with country code, e.g. 919876543210)</label>
      <input value={f.ownerPhone} onChange={(e) => set({ ownerPhone: e.target.value })} />
      <div className="row">
        <div><label>Currency</label>
          <select value={f.currency} onChange={(e) => set({ currency: e.target.value })}>
            {["INR", "AED", "SAR", "QAR", "OMR", "KWD", "BHD"].map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div><label>UPI ID (India only)</label><input value={f.upiId} onChange={(e) => set({ upiId: e.target.value.trim() })} placeholder="shop@okicici" /></div>
      </div>
      <p className="muted" style={{ fontSize: ".8rem", margin: "4px 0 0" }}>
        With a UPI ID, customers can pay you directly (GPay / PhonePe / Paytm) – free, money goes straight to your bank. They send the UPI reference and you confirm it here.
      </p>
      <label className="switch" style={{ marginTop: 8 }}><input type="checkbox" checked={f.cashEnabled} onChange={(e) => set({ cashEnabled: e.target.checked })} /> Accept cash on delivery / at pickup</label>

      <h3>Opening hours</h3>
      <label className="switch"><input type="checkbox" checked={f.isOpen} onChange={(e) => set({ isOpen: e.target.checked })} /> Taking orders (turn off to close for the day)</label>
      <div className="row">
        <div><label>Opens at</label><input type="time" value={f.openTime} onChange={(e) => set({ openTime: e.target.value })} /></div>
        <div><label>Closes at</label><input type="time" value={f.closeTime} onChange={(e) => set({ closeTime: e.target.value })} /></div>
        <div><label>Time zone</label>
          <select value={f.timezone} onChange={(e) => set({ timezone: e.target.value })}>
            {timezones.map((z) => <option key={z}>{z}</option>)}
          </select>
        </div>
      </div>
      <p className="muted" style={{ fontSize: ".8rem", margin: "4px 0 0" }}>Leave both times empty to stay open all day. A closing time earlier than opening (e.g. 18:00–02:00) means past midnight.</p>

      <h3>Orders for later & holidays</h3>
      <label>Customers can order ahead (pre-orders)</label>
      <select value={f.preorderDays} onChange={(e) => set({ preorderDays: e.target.value })} style={{ maxWidth: 280 }}>
        {[["0", "Off – only “as soon as possible”"], ["1", "Up to tomorrow"], ["2", "Up to 2 days ahead"], ["3", "Up to 3 days ahead"], ["7", "Up to 1 week ahead"], ["14", "Up to 2 weeks ahead"], ["30", "Up to 1 month ahead"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <p className="hint">Good for cakes, catering and lunch boxes. Customers can also pre-order while you're closed.</p>
      <label>Holidays (closed all day)</label>
      <HolidayPicker dates={f.closedDates} onChange={(closedDates) => set({ closedDates })} />
      <label>Message on holidays</label>
      <input value={f.holidayNote} maxLength={120} onChange={(e) => set({ holidayNote: e.target.value })} placeholder="e.g. Closed for Onam. Back on Monday!" />

      <h3>Delivery & minimum order</h3>
      <label className="switch"><input type="checkbox" checked={f.pickupEnabled} onChange={(e) => set({ pickupEnabled: e.target.checked })} /> Offer pickup</label>
      <label className="switch"><input type="checkbox" checked={f.deliveryEnabled} onChange={(e) => set({ deliveryEnabled: e.target.checked })} /> Offer delivery</label>
      <div className="row">
        <div><label>Delivery fee</label><input type="number" min="0" value={f.deliveryFee} disabled={!f.deliveryEnabled} onChange={(e) => set({ deliveryFee: e.target.value })} /></div>
        <div><label>Free delivery above (optional)</label><input type="number" min="0" value={f.freeDeliveryAbove} disabled={!f.deliveryEnabled} placeholder="e.g. 500" onChange={(e) => set({ freeDeliveryAbove: e.target.value })} /></div>
        <div><label>Minimum order</label><input type="number" min="0" value={f.minOrder} onChange={(e) => set({ minOrder: e.target.value })} placeholder="0 = none" /></div>
      </div>
      <div className="row">
        <div><label>Extra fee per km</label><input type="number" min="0" step="0.5" value={f.feePerKm} disabled={!f.deliveryEnabled} onChange={(e) => set({ feePerKm: e.target.value })} placeholder="0 = flat fee" /></div>
        <div><label>Deliver up to (km)</label><input type="number" min="0.5" step="0.5" value={f.deliveryRadiusKm} disabled={!f.deliveryEnabled} onChange={(e) => set({ deliveryRadiusKm: e.target.value })} placeholder="empty = no limit" /></div>
        <div><label>Prep time (minutes)</label><input type="number" min="1" value={f.prepMinutes} onChange={(e) => set({ prepMinutes: e.target.value })} /></div>
      </div>
      <label>Shop location (for distance, delivery area and directions)</label>
      <MapPicker value={f.lat != null && f.lng != null ? { lat: f.lat, lng: f.lng } : null} onChange={(p) => set({ lat: p.lat, lng: p.lng })}
        radiusKm={f.deliveryRadiusKm === "" ? null : Number(f.deliveryRadiusKm)} locateLabel="Use this device's location (stand in the shop)" height={260} />
      {(Number(f.feePerKm) > 0 || f.deliveryRadiusKm !== "") && f.lat == null && <div className="notice">Set the shop location on the map, otherwise distance rules can't work.</div>}
      <p className="muted" style={{ fontSize: ".8rem", margin: "4px 0 0" }}>
        Delivery fee = fixed fee + per-km fee × distance. Distance is estimated as straight line × 1.3. Prep time is used for the "arrives in" estimate.
      </p>

      <h3>Store look</h3>
      <label>Tagline (optional)</label>
      <input value={f.tagline} maxLength={80} onChange={(e) => set({ tagline: e.target.value })} placeholder="e.g. Home-style Kerala food since 2010" />
      <div className="row" style={{ alignItems: "end" }}>
        <div>
          <label>Logo</label>
          <div className="photo-pick">
            {f.logoUrl ? <img src={f.logoUrl} alt="" /> : <div className="photo-empty"><Icon name="store" size={24} /></div>}
            <div>
              <label className="btn small light" style={{ display: "inline-block", margin: 0 }}>
                {uploading ? "Uploading…" : f.logoUrl ? "Change" : "Upload logo"}
                <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={uploading} onChange={async (e) => {
                  const file = e.target.files?.[0]; e.target.value = "";
                  if (!file) return;
                  setUploading(true);
                  try { set({ logoUrl: (await client.uploadPhoto(await shrinkImage(file))).url }); } catch (err: any) { setMsg(err.message); } finally { setUploading(false); }
                }} />
              </label>{" "}
              {f.logoUrl && <button className="btn small light" onClick={() => set({ logoUrl: "" })}>Remove</button>}
            </div>
          </div>
        </div>
        <div style={{ flex: "0 0 140px" }}>
          <label>Brand colour</label>
          <input type="color" value={f.themeColor} onChange={(e) => set({ themeColor: e.target.value })} style={{ height: 44, padding: 4 }} />
        </div>
      </div>

      <h3>Daily summary</h3>
      <label className="switch"><input type="checkbox" checked={f.dailySummary} onChange={(e) => set({ dailySummary: e.target.checked })} /> Send me a sales summary on WhatsApp after closing time (or 10 pm)</label>

      <div className="spacer" />
      <button className="btn" onClick={save}>Save settings</button> <span className="muted" style={{ marginLeft: 8 }}>{msg === "Saved" ? <><Icon name="check" size={16} /> Saved</> : msg}</span>
      <p className="muted" style={{ fontSize: ".85rem" }}>
        Tip: you can also send WhatsApp commands to the shop number: <code>out biryani</code>, <code>in biryani</code>, <code>price porotta 15</code>, <code>orders</code>, <code>close</code>, <code>open</code>.
      </p>
    </div>
    <WhatsAppTemplates client={client} />
    </>
  );
}

/** Resize big phone photos (often 3–8 MB) to max 1200px JPEG before uploading. */
async function shrinkImage(file: File): Promise<File> {
  if (file.size < 400_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    return blob ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file; // unsupported format in this browser: send as-is, server validates
  }
}

/** Add / remove holiday dates (shop closed all day). */
function HolidayPicker({ dates, onChange }: { dates: string[]; onChange: (d: string[]) => void }) {
  const [pick, setPick] = useState("");
  const today = new Date().toLocaleDateString("en-CA");
  const upcoming = dates.filter((d) => d >= today).sort();
  return (
    <div>
      <div className="row" style={{ maxWidth: 360 }}>
        <input type="date" min={today} value={pick} onChange={(e) => setPick(e.target.value)} />
        <div style={{ flex: "0 0 auto" }}>
          <button className="btn light" disabled={!pick || dates.includes(pick)} onClick={() => { onChange([...dates.filter((d) => d >= today), pick]); setPick(""); }}><Icon name="plus" size={16} />Add</button>
        </div>
      </div>
      <div className="tag-pick" style={{ marginTop: 8 }}>
        {upcoming.length === 0 && <span className="muted" style={{ fontSize: ".85rem" }}>No holidays planned.</span>}
        {upcoming.map((d) => (
          <span key={d} className="chip on">
            {new Date(`${d}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}
            <button className="link-like" aria-label={`Remove ${d}`} onClick={() => onChange(dates.filter((x) => x !== d))}><Icon name="x" size={13} /></button>
          </span>
        ))}
      </div>
    </div>
  );
}
