import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, money, type PublicOrder } from "../api";
import { VEHICLE_ICON, VEHICLE_LABEL } from "../geo";
import UpiPay from "../components/UpiPay";
import { findMyOrder, friendlyError, rememberOrder } from "../customer";

const PICKUP_STEPS = ["new", "accepted", "ready", "completed"];
const DELIVERY_STEPS = ["new", "accepted", "ready", "out_for_delivery", "completed"];
const LABEL: Record<string, string> = {
  new: "Order received – waiting for the shop to accept",
  accepted: "Accepted – being prepared",
  ready: "Ready! 🎉",
  out_for_delivery: "On the way to you 🛵",
  completed: "Completed – thank you!",
  cancelled: "Cancelled by the shop",
};

export default function OrderStatus() {
  const { code = "" } = useParams();
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [error, setError] = useState("");
  const mine = findMyOrder(code.toUpperCase()); // address / note are kept only on the customer's phone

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

  if (error && !order) {
    return (
      <div className="page center" style={{ paddingTop: 80 }}>
        <div className="error">{/not found/i.test(error) ? `We couldn't find order #${code}. Check the link in your WhatsApp message.` : error}</div>
        <button className="btn" onClick={load}>Try again</button>
      </div>
    );
  }
  if (!order) return <div className="page"><div className="skeleton" /><div className="skeleton" /></div>;
  const waShop = `https://wa.me/${order.shopPhone}?text=${encodeURIComponent(`Hi, about my order #${order.code}`)}`;

  const STEPS = order.fulfilment === "delivery" ? DELIVERY_STEPS : PICKUP_STEPS;
  const step = STEPS.indexOf(order.status);
  const label = order.fulfilment === "delivery" && order.status === "ready" ? "Packed – leaving for delivery soon" : order.fulfilment === "delivery" && order.status === "completed" ? "Delivered – thank you!" : LABEL[order.status] ?? order.status;
  const etaTime = order.eta ? new Date(order.eta.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  return (
    <>
      <header className="topbar">
        <div style={{ minWidth: 0 }}>
          {order.shopSlug ? <Link to={`/s/${order.shopSlug}`} className="back-link">← {order.shopName}</Link> : <h1>{order.shopName}</h1>}
          <small>Order #{order.code}</small>
        </div>
      </header>
      <div className="page">
        {error && <div className="notice">{error}</div>}
        <div className="spacer" />
        <div className="card">
          <h2 style={{ margin: 0 }}>{label}</h2>
          {order.status === "cancelled" && <p style={{ margin: "6px 0 0" }}>If you already paid, contact the shop for a refund.</p>}
          {order.eta && (
            <p className="eta-line" style={{ margin: "6px 0 0" }}>
              ⏱️ {order.fulfilment === "delivery" ? "Arriving" : "Ready"} around <strong>{etaTime}</strong> (about {order.eta.minutes} min)
            </p>
          )}
          {order.status !== "cancelled" && (
            <div className="steps">{STEPS.map((s, i) => <div key={s} className={i <= step ? "done" : ""} />)}</div>
          )}
          <p className="muted" style={{ margin: 0 }}>
            {order.fulfilment === "delivery" ? `🛵 Delivery${order.distanceKm ? ` · ${order.distanceKm} km` : ""}` : "🏪 Pickup"} · placed {new Date(order.createdAt).toLocaleString()}
          </p>
        </div>
        {order.rider && (
          <>
            <div className="spacer" />
            <div className="card rider-card">
              <div className="rider-icon">{VEHICLE_ICON[order.rider.vehicleType] ?? "🛵"}</div>
              <div style={{ flex: 1 }}>
                <strong>{order.rider.name}</strong> is bringing your order
                <div className="muted" style={{ fontSize: ".85rem" }}>
                  {VEHICLE_LABEL[order.rider.vehicleType] ?? order.rider.vehicleType}{order.rider.vehicleNumber ? ` · ${order.rider.vehicleNumber}` : ""}
                </div>
              </div>
              <a className="btn small" href={`tel:+${order.rider.phone}`}>📞 Call</a>
            </div>
          </>
        )}
        {order.fulfilment === "delivery" && !order.hasLocation && ["new", "accepted", "ready"].includes(order.status) && (
          <div className="notice">📍 Help the delivery person find you: send your location to the shop on WhatsApp (📎 → Location).</div>
        )}
        <div className="spacer" />
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Your order</h3>
          {order.items.map((i, k) => (
            <div key={k} className="row" style={{ padding: "4px 0" }}>
              <span>{i.qty} × {i.name} <span className="muted" style={{ fontSize: ".8rem" }}>@ {money(i.unitPrice, order.currency)}</span></span>
              <span style={{ textAlign: "right" }}>{money(i.unitPrice * i.qty, order.currency)}</span>
            </div>
          ))}
          {order.deliveryFee > 0 && (
            <div className="row" style={{ padding: "4px 0" }}>
              <span>Delivery fee</span>
              <span style={{ textAlign: "right" }}>{money(order.deliveryFee, order.currency)}</span>
            </div>
          )}
          <div className="row" style={{ fontWeight: 700, borderTop: "1px solid var(--line)", paddingTop: 8, marginTop: 6 }}>
            <span>Total</span>
            <span style={{ textAlign: "right" }}>{money(order.total, order.currency)}</span>
          </div>
          <p style={{ marginBottom: 0 }}>
            Payment: {order.paymentMethod === "upi" ? "📱 UPI" : `💵 Cash ${order.fulfilment === "delivery" ? "on delivery" : "at pickup"}`}{" "}
            <span className={`badge ${order.paymentStatus === "paid" ? "green" : "amber"}`}>{order.paymentStatus === "claimed" ? "checking" : order.paymentStatus === "unpaid" ? "not paid yet" : "paid"}</span>
          </p>
          {mine?.address && <p className="muted" style={{ margin: "6px 0 0" }}>📍 {mine.address}</p>}
          {mine?.note && <p className="muted" style={{ margin: "4px 0 0" }}>📝 {mine.note}</p>}
        </div>
        <div className="spacer" />
        <UpiPay order={order} onUpdate={setOrder} />
        <div className="contact-row">
          <a className="btn light" href={`tel:+${order.shopPhone}`}>📞 Call shop</a>
          <a className="btn light" href={waShop} target="_blank" rel="noreferrer">💬 WhatsApp shop</a>
        </div>
        <p className="muted center" style={{ fontSize: ".8rem" }}>This page updates by itself. Updates are also sent to you on WhatsApp.</p>
        {order.shopSlug && (
          <div className="contact-row">
            <Link className="btn light" to={`/s/${order.shopSlug}`}>🛍️ Back to menu</Link>
            {["completed", "cancelled", "ready", "out_for_delivery"].includes(order.status) && (
              <Link className="btn light" to={`/s/${order.shopSlug}?reorder=${order.code}`}>🔁 Order again</Link>
            )}
          </div>
        )}
      </div>
    </>
  );
}
