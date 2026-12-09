/**
 * Shop rules: opening hours, delivery fee and minimum order.
 * Pure functions so they can be unit-tested.
 */
export interface ShopRules {
  isOpen: boolean; // manual switch
  openTime: string | null; // "HH:MM" local time
  closeTime: string | null;
  timezone: string;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  deliveryFee: number;
  freeDeliveryAbove: number | null;
  minOrder: number;
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** Minutes since midnight in the shop's time zone. */
export function localMinutes(now: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

/** Is the shop taking orders right now? Handles hours past midnight (e.g. 18:00–02:00). */
export function openNow(shop: Pick<ShopRules, "isOpen" | "openTime" | "closeTime" | "timezone">, now = new Date()): boolean {
  if (!shop.isOpen) return false;
  if (!shop.openTime || !shop.closeTime) return true; // no hours set = open all day
  const open = toMinutes(shop.openTime);
  const close = toMinutes(shop.closeTime);
  if (open === close) return true;
  const t = localMinutes(now, shop.timezone || "Asia/Kolkata");
  return open < close ? t >= open && t < close : t >= open || t < close;
}

/** Human text like "Opens at 10:00" for a closed shop. */
export function closedMessage(shop: Pick<ShopRules, "isOpen" | "openTime">): string {
  if (!shop.isOpen || !shop.openTime) return "The shop is closed right now";
  return `The shop is closed right now. Opens at ${shop.openTime}`;
}

export function deliveryFeeFor(shop: Pick<ShopRules, "deliveryFee" | "freeDeliveryAbove">, fulfilment: string, subtotal: number) {
  if (fulfilment !== "delivery") return 0;
  if (shop.freeDeliveryAbove != null && shop.freeDeliveryAbove > 0 && subtotal >= shop.freeDeliveryAbove) return 0;
  return Math.max(0, shop.deliveryFee || 0);
}

export class RuleError extends Error {}

/** Checks fulfilment and minimum order, then returns the fee and total. */
export function applyShopRules(shop: ShopRules, fulfilment: string, subtotal: number) {
  if (fulfilment === "delivery" && !shop.deliveryEnabled) throw new RuleError("This shop does not deliver. Choose pickup.");
  if (fulfilment === "pickup" && !shop.pickupEnabled) throw new RuleError("This shop does not offer pickup. Choose delivery.");
  if (shop.minOrder > 0 && subtotal < shop.minOrder) {
    throw new RuleError(`Minimum order is ${shop.minOrder}. Add ${Math.round((shop.minOrder - subtotal) * 100) / 100} more.`);
  }
  const deliveryFee = deliveryFeeFor(shop, fulfilment, subtotal);
  return { subtotal, deliveryFee, total: Math.round((subtotal + deliveryFee) * 100) / 100 };
}

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
