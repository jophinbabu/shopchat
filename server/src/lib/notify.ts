import { config } from "../config.js";
import { wa } from "./whatsapp.js";

type OrderWithItems = {
  code: string;
  customerName: string;
  customerPhone: string;
  fulfilment: string;
  address: string | null;
  note: string | null;
  total: number;
  deliveryFee?: number;
  items: { name: string; qty: number; unitPrice: number }[];
};
type ShopLite = { name: string; slug: string; ownerPhone: string; currency: string };

export const money = (n: number, currency: string) =>
  currency === "INR" ? `₹${n.toFixed(n % 1 ? 2 : 0)}` : `${currency} ${n.toFixed(2)}`;

export function orderSummary(order: OrderWithItems, currency: string): string {
  const lines = order.items.map((i) => `• ${i.qty} × ${i.name} – ${money(i.unitPrice * i.qty, currency)}`);
  return [
    ...lines,
    order.deliveryFee ? `Delivery fee – ${money(order.deliveryFee, currency)}` : "",
    `*Total: ${money(order.total, currency)}*`,
    order.fulfilment === "delivery" ? `Delivery to: ${order.address ?? "-"}` : "Pickup",
    order.note ? `Note: ${order.note}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export async function notifyOwnerNewOrder(shop: ShopLite, order: OrderWithItems) {
  await wa.text(
    shop.ownerPhone,
    `🛒 *New order #${order.code}*\nFrom: ${order.customerName} (+${order.customerPhone})\n\n${orderSummary(order, shop.currency)}\n\nOpen dashboard: ${config.publicBaseUrl}/admin`,
  );
}

export async function notifyCustomerConfirmation(shop: ShopLite, order: OrderWithItems) {
  await wa.text(
    order.customerPhone,
    `Thanks ${order.customerName}! 🙏 Your order *#${order.code}* at ${shop.name} is received.\n\n${orderSummary(order, shop.currency)}\n\nTrack it: ${config.publicBaseUrl}/o/${order.code}`,
  );
}

const STATUS_TEXT: Record<string, string> = {
  accepted: "✅ has been accepted and is being prepared.",
  ready: "🎉 is ready!",
  completed: "is completed. Thank you for ordering!",
  cancelled: "was cancelled by the shop. Please contact them for details.",
};

export async function notifyCustomerStatus(shop: ShopLite, order: OrderWithItems & { status: string }) {
  const msg = STATUS_TEXT[order.status];
  if (!msg) return;
  const extra =
    order.status === "ready" ? (order.fulfilment === "delivery" ? " It's on the way." : " You can pick it up now.") : "";
  await wa.text(order.customerPhone, `Your order *#${order.code}* at ${shop.name} ${msg}${extra}`);
}
