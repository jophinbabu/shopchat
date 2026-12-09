import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, money, type PublicOrder } from "../api";
import { VEHICLE_ICON, VEHICLE_LABEL } from "../geo";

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

  useEffect(() => {
    const load = () => api.order(code).then(setOrder).catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 15000); // refresh every 15 s
    return () => clearInterval(t);
  }, [code]);

  if (error) return <div className="page"><div className="error">{error}</div></div>;
  if (!order) return <div className="page"><p className="muted center">Loading…</p></div>;

  const STEPS = order.fulfilment === "delivery" ? DELIVERY_STEPS : PICKUP_STEPS;
  const step = STEPS.indexOf(order.status);
  const label = order.fulfilment === "delivery" && order.status === "ready" ? "Packed – leaving for delivery soon" : order.fulfilment === "delivery" && order.status === "completed" ? "Delivered – thank you!" : LABEL[order.status] ?? order.status;
  const etaTime = order.eta ? new Date(order.eta.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  return (
    <>
      <header className="topbar"><h1>{order.shopName}</h1><small>Order #{order.code}</small></header>
      <div className="page">
        <div className="spacer" />
        <div className="card">
          <h2 style={{ margin: 0 }}>{label}</h2>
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
          {order.items.map((i, k) => (
            <div key={k} className="row" style={{ padding: "4px 0" }}>
              <span>{i.qty} × {i.name}</span>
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
            Payment: <span className={`badge ${order.paymentStatus === "paid" ? "green" : "amber"}`}>{order.paymentStatus}</span>
          </p>
        </div>
        {order.upiLink && order.paymentStatus !== "paid" && order.status !== "cancelled" && (
          <>
            <div className="spacer" />
            <a className="btn block" style={{ display: "block", textAlign: "center", textDecoration: "none" }} href={order.upiLink}>
              Pay {money(order.total, order.currency)} with UPI
            </a>
            <p className="muted center" style={{ fontSize: ".8rem" }}>Opens GPay / PhonePe / Paytm on your phone.</p>
          </>
        )}
        <p className="muted center" style={{ fontSize: ".85rem" }}>
          Updates are also sent to you on WhatsApp. Questions? <a href={`tel:+${order.shopPhone}`}>Call the shop</a>
        </p>
        {order.shopSlug && ["completed", "cancelled", "ready"].includes(order.status) && (
          <Link className="btn block light" style={{ display: "block", textAlign: "center", textDecoration: "none" }} to={`/s/${order.shopSlug}?reorder=${order.code}`}>
            🔁 Order again
          </Link>
        )}
      </div>
    </>
  );
}
