import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, money, type PublicOrder, whenText } from "../api";
import { VEHICLE_LABEL } from "../geo";
import UpiPay from "../components/UpiPay";
import Icon, { VEHICLE_ICON_NAME, type IconName } from "../components/Icon";
import { findMyOrder, friendlyError, rememberOrder } from "../customer";

const PICKUP_STEPS = ["new", "accepted", "ready", "completed"];
const DELIVERY_STEPS = ["new", "accepted", "ready", "out_for_delivery", "completed"];
const STEP_TEXT: Record<string, string> = { new: "Order placed", accepted: "Accepted by the shop", ready: "Ready", out_for_delivery: "Out for delivery", completed: "Completed" };

function headline(o: PublicOrder): { title: string; sub: string; icon: IconName; tone: "" | "done" | "bad" } {
  const d = o.fulfilment === "delivery";
  switch (o.status) {
    case "new": return o.scheduledFor
      ? { title: "Pre-order placed", sub: "Waiting for the shop to confirm", icon: "calendar", tone: "" }
      : { title: "Order placed", sub: "Waiting for the shop to accept", icon: "receipt", tone: "" };
    case "accepted": return { title: "Preparing your order", sub: "The shop has accepted it", icon: "clock", tone: "" };
    case "ready": return d ? { title: "Packed", sub: "Leaving for delivery soon", icon: "box", tone: "" } : { title: "Ready for pickup", sub: "Show your order number at the counter", icon: "checkCircle", tone: "done" };
    case "out_for_delivery": return { title: "On the way", sub: "Your order has left the shop", icon: o.rider ? VEHICLE_ICON_NAME[o.rider.vehicleType] ?? "scooter" : "scooter", tone: "" };
    case "completed": return { title: d ? "Delivered" : "Picked up", sub: "Thank you for ordering!", icon: "checkCircle", tone: "done" };
    case "cancelled": return o.cancelledBy === "customer"
      ? { title: "You cancelled this order", sub: "The shop has been told", icon: "x", tone: "bad" }
      : { title: "Cancelled by the shop", sub: "Please contact the shop if you have questions", icon: "x", tone: "bad" };
    default: return { title: o.status, sub: "", icon: "receipt", tone: "" };
  }
}

/** Live countdown to `until` (ISO), in seconds. */
function useSecondsLeft(until: string | null) {
  const calc = () => (until ? Math.max(0, Math.ceil((new Date(until).getTime() - Date.now()) / 1000)) : 0);
  const [left, setLeft] = useState(calc);
  useEffect(() => {
    setLeft(calc());
    if (!until) return;
    const t = setInterval(() => setLeft(calc()), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [until]);
  return left;
}

export default function OrderStatus() {
  const { code = "" } = useParams();
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [error, setError] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const mine = findMyOrder(code.toUpperCase()); // address / note / cancel key are kept only on the customer's phone

  const load = useCallback(() => api.order(code).then((o) => { setOrder(o); setError(""); }).catch((e) => setError(friendlyError(e))), [code]);

  useEffect(() => {
    load();
    // refresh every 15 s while the order is open, and right away when they come back (e.g. from the UPI app)
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 15000);
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("online", onVisible); };
  }, [load]);

  // opened from a WhatsApp link on a new phone? remember it so it shows under "My orders"
  useEffect(() => {
    if (order?.shopSlug && !findMyOrder(order.code)) {
      rememberOrder({ code: order.code, slug: order.shopSlug, shopName: order.shopName, total: order.total, currency: order.currency, createdAt: order.createdAt, fulfilment: order.fulfilment });
    }
  }, [order]);

  const canCancel = Boolean(mine?.cancelToken && order?.canCancelUntil && order.status === "new");
  const secondsLeft = useSecondsLeft(canCancel ? order!.canCancelUntil : null);

  async function cancel() {
    if (!order || !mine?.cancelToken) return;
    setCancelling(true);
    try {
      setOrder(await api.cancel(order.code, mine.cancelToken));
      setConfirmCancel(false);
    } catch (e) {
      setError(friendlyError(e));
      setConfirmCancel(false);
      load();
    } finally {
      setCancelling(false);
    }
  }

  if (error && !order) {
    return (
      <div className="page center" style={{ paddingTop: 80 }}>
        <div className="error"><Icon name="alert" />{/not found/i.test(error) ? `We couldn't find order #${code}. Check the link in your WhatsApp message.` : error}</div>
        <button className="btn" onClick={load}><Icon name="refresh" size={16} />Try again</button>
      </div>
    );
  }
  if (!order) return <div className="page"><div className="skeleton" style={{ height: 180, marginTop: 24 }} /><div className="skeleton" /></div>;
  const waShop = `https://wa.me/${order.shopPhone}?text=${encodeURIComponent(`Hi, about my order #${order.code}`)}`;

  const STEPS = order.fulfilment === "delivery" ? DELIVERY_STEPS : PICKUP_STEPS;
  const step = STEPS.indexOf(order.status);
  const h = headline(order);
  const etaTime = order.eta ? new Date(order.eta.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  const unpaidUpi = order.paymentMethod === "upi" && order.paymentStatus !== "paid";

  return (
    <div className="store-bg" style={{ background: "var(--bg)" }}>
      <header className="topbar">
        <div style={{ minWidth: 0 }}>
          {order.shopSlug ? <Link to={`/s/${order.shopSlug}`} className="back-link"><Icon name="chevronLeft" />{order.shopName}</Link> : <h1>{order.shopName}</h1>}
        </div>
        <span className="muted tabular" style={{ fontSize: ".85rem" }}>Order #{order.code}</span>
      </header>
      <div className="page" style={{ paddingTop: 16 }}>
        {error && <div className="notice"><Icon name="info" />{error}</div>}

        <div className="card" style={{ padding: 0 }}>
          <div className="status-hero">
            <div className={`s-icon ${h.tone}`}><Icon name={h.icon} size={28} /></div>
            <h2>{h.title}</h2>
            <p>{h.sub}</p>
            {order.scheduledFor && !["completed", "cancelled", "out_for_delivery"].includes(order.status) ? (
              <>
                <div className="eta-big tabular" style={{ fontSize: "1.6rem" }}>{whenText(order.scheduledFor)}</div>
                <p style={{ marginTop: 0 }}>Scheduled {order.fulfilment === "delivery" ? "delivery" : "pickup"} time</p>
              </>
            ) : order.eta && order.status !== "completed" && (
              <>
                <div className="eta-big tabular">{etaTime}</div>
                <p style={{ marginTop: 0 }}>{order.fulfilment === "delivery" ? "Estimated arrival" : "Estimated ready time"} · about {order.eta.minutes} min</p>
              </>
            )}
          </div>
          {order.status !== "cancelled" && (
            <div style={{ padding: "0 20px 20px" }}>
              <ol className="timeline">
                {STEPS.map((s, i) => (
                  <li key={s} className={`${i < step || (i === step && s === "completed") ? "done" : ""} ${i === step && s !== "completed" ? "current done" : ""}`}>
                    <span className="t-dot">{i <= step && <Icon name="check" size={13} strokeWidth={3} />}</span>
                    <span className="t-text">{s === "ready" && order.fulfilment === "delivery" ? "Packed" : s === "completed" && order.fulfilment === "delivery" ? "Delivered" : STEP_TEXT[s]}</span>
                  </li>
                ))}
              </ol>
              {canCancel && secondsLeft > 0 && (
                <div className="cancel-box">
                  <CountdownRing seconds={secondsLeft} total={120} />
                  <div style={{ flex: 1 }}>
                    <strong style={{ fontSize: ".92rem" }}>Changed your mind?</strong>
                    <small>You can cancel until the shop accepts it.</small>
                  </div>
                  <button className="btn small danger" onClick={() => setConfirmCancel(true)}>Cancel order</button>
                </div>
              )}
            </div>
          )}
          {order.status === "cancelled" && order.paymentStatus !== "unpaid" && order.paymentMethod === "upi" && (
            <div style={{ padding: "0 20px 20px" }}><div className="notice" style={{ margin: 0 }}><Icon name="info" />You paid by UPI – the shop will refund you. Contact them if you don't get it.</div></div>
          )}
        </div>

        {order.rider && order.status === "out_for_delivery" && (
          <>
            <div className="spacer" />
            <div className="card rider-card">
              <div className="rider-icon"><Icon name={VEHICLE_ICON_NAME[order.rider.vehicleType] ?? "scooter"} size={24} /></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <strong>{order.rider.name}</strong>
                <div className="muted" style={{ fontSize: ".85rem" }}>
                  {VEHICLE_LABEL[order.rider.vehicleType] ?? order.rider.vehicleType}{order.rider.vehicleNumber ? ` · ${order.rider.vehicleNumber}` : ""}
                </div>
              </div>
              <a className="btn small" href={`tel:+${order.rider.phone}`}><Icon name="phone" size={16} />Call</a>
            </div>
          </>
        )}
        {order.fulfilment === "delivery" && !order.hasLocation && ["new", "accepted", "ready"].includes(order.status) && (
          <div className="banner info"><Icon name="pin" />Help the delivery person find you: send your location to the shop on WhatsApp (attach → Location).</div>
        )}

        {unpaidUpi && order.status !== "cancelled" && <><div className="spacer" /><UpiPay order={order} onUpdate={setOrder} /></>}

        <div className="spacer" />
        <div className="bill order-bill">
          <div className="bill-shop">{order.shopName}</div>
          <div className="bill-code">#{order.code}</div>
          {order.items.map((i, k) => (
            <div key={k} className="bill-row" style={{ color: "var(--text)" }}>
              <span><b style={{ fontWeight: 650 }}>{i.qty} ×</b> {i.name}{i.note && <small className="muted" style={{ display: "block" }}>“{i.note}”</small>}</span>
              <span className="tabular">{money(i.unitPrice * i.qty, order.currency)}</span>
            </div>
          ))}
          {order.deliveryFee > 0 && <div className="bill-row"><span>Delivery fee{order.distanceKm ? ` · ${order.distanceKm} km` : ""}</span><span className="tabular">{money(order.deliveryFee, order.currency)}</span></div>}
          <div className="bill-row total"><span>Total</span><span className="tabular">{money(order.total, order.currency)}</span></div>
          <div className="kv" style={{ marginTop: 8 }}>
            <span>Payment</span>
            <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
              {order.paymentMethod === "upi" ? "UPI" : `Cash ${order.fulfilment === "delivery" ? "on delivery" : "at pickup"}`}
              <span className={`badge ${order.paymentStatus === "paid" ? "green" : "amber"}`}>{order.paymentStatus === "claimed" ? "Checking" : order.paymentStatus === "unpaid" ? "Not paid" : "Paid"}</span>
            </span>
          </div>
          <div className="kv"><span>Placed</span><span>{new Date(order.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span></div>
          {mine?.address && <div className="kv"><span>Address</span><span style={{ textAlign: "right", maxWidth: "65%", fontWeight: 500 }}>{mine.address}</span></div>}
          {mine?.note && <div className="kv"><span>Note</span><span style={{ textAlign: "right", maxWidth: "65%", fontWeight: 500 }}>{mine.note}</span></div>}
        </div>
        {!unpaidUpi && order.paymentMethod === "upi" && <><div className="spacer" /><UpiPay order={order} onUpdate={setOrder} /></>}

        <div className="contact-row">
          <a className="btn light" href={`tel:+${order.shopPhone}`}><Icon name="phone" size={16} />Call shop</a>
          <a className="btn light" href={waShop} target="_blank" rel="noreferrer"><Icon name="message" size={16} />WhatsApp</a>
        </div>
        {order.shopSlug && ["completed", "cancelled", "ready", "out_for_delivery"].includes(order.status) && (
          <div className="contact-row">
            <Link className="btn ghost" to={`/s/${order.shopSlug}?reorder=${order.code}`}><Icon name="repeat" size={16} />Order again</Link>
          </div>
        )}
        <p className="hint center" style={{ marginTop: 16 }}>This page updates by itself. Updates also come on WhatsApp.</p>
      </div>

      {confirmCancel && (
        <div className="sheet-bg" onClick={() => setConfirmCancel(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><h2>Cancel order #{order.code}?</h2></div>
            <p className="muted" style={{ marginTop: 0 }}>The shop will be told right away.{order.paymentStatus !== "unpaid" ? " If you already paid by UPI, the shop will refund you." : ""}</p>
            <button className="btn block danger solid" disabled={cancelling || secondsLeft === 0} onClick={cancel}>{cancelling ? "Cancelling…" : "Yes, cancel my order"}</button>
            <button className="btn block light" style={{ marginTop: 8 }} onClick={() => setConfirmCancel(false)}>Keep my order</button>
          </div>
        </div>
      )}
    </div>
  );
}

function CountdownRing({ seconds, total }: { seconds: number; total: number }) {
  const r = 16, c = 2 * Math.PI * r;
  return (
    <svg className="ring" viewBox="0 0 38 38" aria-hidden>
      <circle cx="19" cy="19" r={r} fill="none" stroke="var(--line)" strokeWidth="3" />
      <circle cx="19" cy="19" r={r} fill="none" stroke="var(--danger)" strokeWidth="3" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, seconds / total))} transform="rotate(-90 19 19)" style={{ transition: "stroke-dashoffset 1s linear" }} />
      <text x="19" y="22.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--text)">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</text>
    </svg>
  );
}
