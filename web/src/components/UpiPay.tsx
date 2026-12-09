import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { api, money, type PublicOrder } from "../api";

/**
 * Pay the shop directly by UPI: a Pay button (opens the UPI app on phones), a QR code
 * (scan from another phone when ordering on a laptop) and "I've paid" with the reference number.
 */
export default function UpiPay({ order, onUpdate }: { order: PublicOrder; onUpdate: (o: PublicOrder) => void }) {
  const [qr, setQr] = useState("");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (order.upiLink) QRCode.toDataURL(order.upiLink, { width: 440, margin: 1 }).then(setQr).catch(() => setQr(""));
  }, [order.upiLink]);

  if (!order.upiLink || order.status === "cancelled") return null;
  const amount = money(order.total, order.currency);

  if (order.paymentStatus === "paid") return <div className="pay-box paid">✅ Payment of {amount} received by the shop. Thank you!</div>;
  if (order.paymentStatus === "claimed") {
    return (
      <div className="pay-box">
        ⏳ Thanks! The shop will confirm your payment of {amount} shortly.
        <div className="muted" style={{ fontSize: ".8rem" }}>UPI reference: {order.paymentRef}</div>
      </div>
    );
  }

  async function submit() {
    setBusy(true);
    setError("");
    try {
      onUpdate(await api.claimPaid(order.code, ref));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pay-box">
      <strong>Pay {amount} by UPI</strong>
      <a className="btn block" style={{ display: "block", textAlign: "center", textDecoration: "none", marginTop: 10 }} href={order.upiLink}>
        📱 Pay {amount} now
      </a>
      <p className="muted center" style={{ fontSize: ".8rem", margin: "6px 0" }}>Opens GPay / PhonePe / Paytm / BHIM with the amount filled in.</p>
      <p className="muted" style={{ fontSize: ".78rem", margin: "0 0 8px" }}>
        App says “bank limit” or won't open? Scan the QR below from your UPI app, or copy the UPI ID and pay {amount} by hand. Nothing is charged when it fails.
      </p>
      {qr && (
        <details>
          <summary style={{ cursor: "pointer" }}>Ordering on a computer? Scan this QR with your phone</summary>
          <img src={qr} alt={`UPI QR code to pay ${amount}`} className="upi-qr" />
        </details>
      )}
      {order.upiId && (
        <p className="muted" style={{ fontSize: ".85rem", margin: "8px 0 0" }}>
          Or pay to UPI ID <code>{order.upiId}</code>{" "}
          <button className="btn small light" onClick={() => navigator.clipboard?.writeText(order.upiId!).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button>
        </p>
      )}
      <hr />
      <label>Paid? Enter the UPI reference number (UTR)</label>
      <small className="muted">In your UPI app: open the payment → “UPI Ref No.” or “UTR”, usually 12 digits.</small>
      <div className="row" style={{ marginTop: 6 }}>
        <input value={ref} inputMode="numeric" placeholder="e.g. 412345678901" onChange={(e) => setRef(e.target.value.replace(/\s/g, ""))} />
        <div style={{ flex: "0 0 auto" }}>
          <button className="btn" disabled={busy || ref.length < 6} onClick={submit}>{busy ? "Sending…" : "I've paid"}</button>
        </div>
      </div>
      {error && <div className="error">{error}</div>}
    </div>
  );
}
