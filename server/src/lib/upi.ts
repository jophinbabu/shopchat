/**
 * Builds a UPI "intent" link. On a phone, tapping it opens GPay / PhonePe / Paytm
 * with the amount filled in. No payment gateway or fees needed.
 * The shop owner confirms payment manually (marks the order "paid") for now.
 */
export function upiLink(opts: { upiId: string; payeeName: string; amount: number; note: string }): string {
  const params = new URLSearchParams({
    pa: opts.upiId,
    pn: opts.payeeName,
    am: opts.amount.toFixed(2),
    cu: "INR",
    tn: opts.note,
  });
  return `upi://pay?${params.toString()}`;
}
