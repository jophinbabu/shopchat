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
  // distance-based delivery (optional)
  lat?: number | null;
  lng?: number | null;
  deliveryRadiusKm?: number | null;
  feePerKm?: number;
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

export function deliveryFeeFor(
  shop: Pick<ShopRules, "deliveryFee" | "freeDeliveryAbove" | "feePerKm">,
  fulfilment: string,
  subtotal: number,
  distanceKm?: number | null,
) {
  if (fulfilment !== "delivery") return 0;
  if (shop.freeDeliveryAbove != null && shop.freeDeliveryAbove > 0 && subtotal >= shop.freeDeliveryAbove) return 0;
  const perKm = shop.feePerKm && distanceKm ? Math.ceil(shop.feePerKm * distanceKm) : 0; // whole rupees/dirhams
  return Math.max(0, (shop.deliveryFee || 0) + perKm);
}

/** Does this shop need the customer's location for delivery orders? */
export const needsLocation = (shop: Pick<ShopRules, "lat" | "lng" | "deliveryRadiusKm" | "feePerKm">) =>
  shop.lat != null && shop.lng != null && (Boolean(shop.deliveryRadiusKm) || Boolean(shop.feePerKm));

export class RuleError extends Error {}

/** Checks fulfilment and minimum order, then returns the fee and total. */
export function applyShopRules(
  shop: ShopRules & { deliveryPausedUntil?: Date | null },
  fulfilment: string,
  subtotal: number,
  distanceKm: number | null = null,
) {
  if (fulfilment === "delivery" && shop.deliveryPausedUntil && shop.deliveryPausedUntil.getTime() > Date.now()) {
    throw new RuleError(`Delivery is paused until ${clockTime(shop.deliveryPausedUntil, shop.timezone)}. ${shop.pickupEnabled ? "Choose pickup or try again later." : "Please try again later."}`);
  }
  if (fulfilment === "delivery" && !shop.deliveryEnabled) throw new RuleError("This shop does not deliver. Choose pickup.");
  if (fulfilment === "pickup" && !shop.pickupEnabled) throw new RuleError("This shop does not offer pickup. Choose delivery.");
  if (shop.minOrder > 0 && subtotal < shop.minOrder) {
    throw new RuleError(`Minimum order is ${shop.minOrder}. Add ${Math.round((shop.minOrder - subtotal) * 100) / 100} more.`);
  }
  if (fulfilment === "delivery" && needsLocation(shop)) {
    if (distanceKm == null) throw new RuleError("Please share your delivery location (tap “Use my current location” or pick it on the map).");
    if (shop.deliveryRadiusKm && distanceKm > shop.deliveryRadiusKm) {
      throw new RuleError(`Sorry, we deliver only within ${shop.deliveryRadiusKm} km. Your location is about ${distanceKm} km away. You can choose pickup instead.`);
    }
  }
  const deliveryFee = deliveryFeeFor(shop, fulfilment, subtotal, distanceKm);
  return { subtotal, deliveryFee, total: Math.round((subtotal + deliveryFee) * 100) / 100 };
}

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

// ---------- busy mode & paused delivery ----------
export interface BusyState {
  prepMinutes: number;
  busyExtraMinutes: number;
  busyUntil: Date | null;
  deliveryPausedUntil: Date | null;
  timezone: string;
}

export const isBusy = (s: BusyState, now = new Date()) => s.busyExtraMinutes > 0 && !!s.busyUntil && s.busyUntil.getTime() > now.getTime();
export const isDeliveryPaused = (s: BusyState, now = new Date()) => !!s.deliveryPausedUntil && s.deliveryPausedUntil.getTime() > now.getTime();
/** Prep time customers see right now (normal + busy extra). */
export const effectivePrep = (s: BusyState, now = new Date()) => s.prepMinutes + (isBusy(s, now) ? s.busyExtraMinutes : 0);
export const clockTime = (d: Date, timezone: string) =>
  d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: timezone || "Asia/Kolkata" });
