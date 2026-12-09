import { config } from "../config.js";
import * as repo from "../repo.js";
import { wa } from "./whatsapp.js";
import { TEMPLATES } from "./templates.js";
import { estimateArrival, type Vehicle } from "./geo.js";

/**
 * Order notifications. WhatsApp rule: a normal message is only allowed within 24 hours of the
 * person's last message to the shop. Outside that window we send an approved template instead.
 */
type OrderWithItems = {
  code: string;
  customerName: string;
  customerPhone: string;
  fulfilment: string;
  address: string | null;
  note: string | null;
  total: number;
  deliveryFee?: number;
  items: { name: string; qty: number; unitPrice: number; note?: string | null }[];
  scheduledFor?: Date | null;
};
type ShopLite = { id: number; name: string; slug: string; ownerPhone: string; currency: string; prepMinutes?: number; timezone?: string };
type RiderLite = { name: string; phone: string; vehicleType: string; vehicleNumber: string | null } | null | undefined;
const VEHICLE_ICON: Record<string, string> = { bike: "🏍️", scooter: "🛵", cycle: "🚲", car: "🚗", walk: "🚶" };

export const money = (n: number, currency: string) =>
  currency === "INR" ? `₹${n.toFixed(n % 1 ? 2 : 0)}` : `${currency} ${n.toFixed(2)}`;

/** "Sat 14 Dec, 5:00 pm" in the shop's time zone. */
export const whenText = (d: Date, timezone = "Asia/Kolkata") =>
  d.toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: timezone });

export function orderSummary(order: OrderWithItems, currency: string, timezone?: string): string {
  const lines = order.items.map((i) => `• ${i.qty} × ${i.name} – ${money(i.unitPrice * i.qty, currency)}${i.note ? `\n   ✏️ ${i.note}` : ""}`);
  return [
    ...lines,
    order.deliveryFee ? `Delivery fee – ${money(order.deliveryFee, currency)}` : "",
    `*Total: ${money(order.total, currency)}*`,
    order.scheduledFor ? `🗓️ *For: ${whenText(order.scheduledFor, timezone)}*` : "",
    order.fulfilment === "delivery" ? `Delivery to: ${order.address ?? "-"}` : "Pickup",
    order.note ? `Note: ${order.note}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Free-form text inside the 24 h window, otherwise the template. */
async function smartSend(shopId: number, to: string, text: string, template: { name: string; params: string[] }) {
  if (await repo.inServiceWindow(shopId, to)) return wa.text(to, text);
  return wa.template(to, template.name, template.params);
}

const itemsShort = (o: OrderWithItems) => o.items.map((i) => `${i.qty} × ${i.name}${i.note ? ` (${i.note})` : ""}`).join(", ").slice(0, 200);

export async function notifyOwnerNewOrder(shop: ShopLite, order: OrderWithItems) {
  const dashboard = `${config.publicBaseUrl}/admin`;
  await smartSend(
    shop.id,
    shop.ownerPhone,
    `🛒 *New ${order.scheduledFor ? "PRE-ORDER" : "order"} #${order.code}*\nFrom: ${order.customerName} (+${order.customerPhone})\n\n${orderSummary(order, shop.currency, shop.timezone)}\n\nOpen dashboard: ${dashboard}`,
    { name: TEMPLATES.newOrder, params: [order.code, order.customerName, `+${order.customerPhone}`, (order.scheduledFor ? `For ${whenText(order.scheduledFor, shop.timezone)}: ` : "") + itemsShort(order), money(order.total, shop.currency), dashboard] },
  );
}

export async function notifyCustomerConfirmation(shop: ShopLite, order: OrderWithItems) {
  const track = `${config.publicBaseUrl}/o/${order.code}`;
  await smartSend(
    shop.id,
    order.customerPhone,
    `Thanks ${order.customerName}! 🙏 Your order *#${order.code}* at ${shop.name} is received.\n\n${orderSummary(order, shop.currency, shop.timezone)}\n\nTrack it: ${track}`,
    { name: TEMPLATES.orderReceived, params: [order.customerName, order.code, shop.name, money(order.total, shop.currency), track] },
  );
}

const STATUS_TEXT: Record<string, string> = {
  accepted: "It has been accepted and is being prepared.",
  out_for_delivery: "It is out for delivery.",
  ready: "It is ready!",
  completed: "It is completed. Thank you for ordering!",
  cancelled: "It was cancelled by the shop. Please contact them for details.",
};

export async function notifyCustomerStatus(
  shop: ShopLite,
  order: OrderWithItems & { status: string; createdAt: Date; outForDeliveryAt: Date | null; distanceKm: number | null; rider?: RiderLite },
) {
  const base = STATUS_TEXT[order.status];
  if (!base) return;
  let extra = "";
  if (order.status === "ready") extra = order.fulfilment === "delivery" ? " It will leave for delivery soon." : " You can pick it up now.";
  if (order.status === "out_for_delivery") {
    const r = order.rider;
    const eta = estimateArrival(order, shop.prepMinutes ?? 15, (r?.vehicleType as Vehicle) ?? "bike");
    const time = eta ? eta.at.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: shop.timezone ?? "Asia/Kolkata" }) : "";
    if (r) extra += ` ${r.name} is bringing it ${VEHICLE_ICON[r.vehicleType] ?? ""} ${r.vehicleNumber ?? ""} – call +${r.phone}.`.replace(/\s+/g, " ");
    if (eta) extra += ` Expected around ${time} (about ${eta.minutes} min).`;
  }
  const track = `${config.publicBaseUrl}/o/${order.code}`;
  await smartSend(shop.id, order.customerPhone, `Your order *#${order.code}* at ${shop.name}: ${base}${extra}`, {
    name: TEMPLATES.orderUpdate,
    params: [order.code, shop.name, `${base}${extra}`, track],
  });
}

export async function notifyOwnerSummary(
  shop: ShopLite,
  dateLabel: string,
  s: { orders: number; revenue: number; average: number; cancelled: number; topItems: { name: string; qty: number }[] },
) {
  const top = s.topItems[0] ? `${s.topItems[0].name} (${s.topItems[0].qty})` : "none";
  const text = [
    `📊 *${shop.name} – ${dateLabel}*`,
    `Orders: ${s.orders}${s.cancelled ? ` (+${s.cancelled} cancelled)` : ""}`,
    `Sales: ${money(s.revenue, shop.currency)}`,
    `Average order: ${money(s.average, shop.currency)}`,
    `Top items: ${s.topItems.slice(0, 3).map((i) => `${i.name} ×${i.qty}`).join(", ") || "none"}`,
    `Details: ${config.publicBaseUrl}/admin`,
  ].join("\n");
  await smartSend(shop.id, shop.ownerPhone, text, {
    name: TEMPLATES.dailySummary,
    params: [shop.name, dateLabel, String(s.orders), money(s.revenue, shop.currency), top],
  });
}

/** Tell the customer the shop confirmed (or couldn't find) their UPI payment. */
export async function notifyPayment(shop: ShopLite, order: OrderWithItems, received: boolean) {
  const track = `${config.publicBaseUrl}/o/${order.code}`;
  const msg = received
    ? `Payment of ${money(order.total, shop.currency)} received. Thank you!`
    : `We couldn't find your payment of ${money(order.total, shop.currency)}. Please check the reference number or contact the shop.`;
  await smartSend(shop.id, order.customerPhone, `${received ? "✅" : "⚠️"} Order *#${order.code}* at ${shop.name}: ${msg}`, {
    name: TEMPLATES.orderUpdate,
    params: [order.code, shop.name, msg, track],
  });
}

/** Tell the owner a customer cancelled (within the 2-minute window). */
export async function notifyOwnerCancelled(shop: ShopLite, order: OrderWithItems & { paymentStatus?: string; paymentMethod?: string }) {
  const paid = order.paymentMethod === "upi" && order.paymentStatus && order.paymentStatus !== "unpaid";
  const msg = `The customer ${order.customerName} cancelled order #${order.code} (${money(order.total, shop.currency)}).${paid ? " They said they paid by UPI – please refund them." : ""}`;
  await smartSend(shop.id, shop.ownerPhone, `❌ ${msg}`, {
    name: TEMPLATES.orderUpdate,
    params: [order.code, shop.name, msg, `${config.publicBaseUrl}/admin`],
  });
}
