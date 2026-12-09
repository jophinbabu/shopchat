/**
 * UPI payments straight to the shop owner's UPI ID (GPay / PhonePe / Paytm / BHIM). Free, no gateway.
 * The customer pays in their UPI app and types the reference number (UTR); the owner confirms it.
 */
export function upiLink(opts: { upiId: string; payeeName: string; amount: number; note: string }): string {
  // encodeURIComponent (not URLSearchParams) so spaces show as spaces, not "+", in UPI apps
  const q = [
    ["pa", opts.upiId],
    ["pn", opts.payeeName.slice(0, 50)],
    ["am", opts.amount.toFixed(2)],
    ["cu", "INR"],
    ["tn", opts.note.slice(0, 50)],
  ].map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, "@")}`); // keep "@" readable: some UPI apps don't decode %40
  return `upi://pay?${q.join("&")}`;
}

/** name@bank style UPI ID, e.g. jophin@okicici, 9876543210@ybl */
export const UPI_ID = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;

/** UPI reference numbers are usually 12 digits; allow 6–35 letters/digits for other apps' formats. */
export const UPI_REF = /^[A-Za-z0-9]{6,35}$/;
