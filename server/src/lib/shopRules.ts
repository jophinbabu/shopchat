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

/** "YYYY-MM-DD" in the shop's time zone. */
export const localDay = (t: Date, timezone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: timezone || "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(t);

type HolidayShop = { closedDates?: string | null; timezone: string };
export const holidayDates = (shop: HolidayShop) => (shop.closedDates ?? "").split(",").map((d) => d.trim()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
/** Is this instant on one of the shop's holidays? */
export const isHoliday = (shop: HolidayShop, t = new Date()) => holidayDates(shop).includes(localDay(t, shop.timezone));

/** Is a local time (minutes since midnight) inside opening hours? Handles hours past midnight (e.g. 18:00–02:00). */
export function withinHours(shop: Pick<ShopRules, "openTime" | "closeTime">, minutes: number): boolean {
  if (!shop.openTime || !shop.closeTime) return true; // no hours set = open all day
  const open = toMinutes(shop.openTime);
  const close = toMinutes(shop.closeTime);
  if (open === close) return true;
  return open < close ? minutes >= open && minutes < close : minutes >= open || minutes < close;
}

/** Is the shop taking orders right now? Handles hours past midnight (e.g. 18:00–02:00). */
export function openNow(shop: Pick<ShopRules, "isOpen" | "openTime" | "closeTime" | "timezone"> & { closedDates?: string | null }, now = new Date()): boolean {
  if (!shop.isOpen) return false;
  if (isHoliday(shop, now)) return false;
  if (!shop.openTime || !shop.closeTime) return true; // no hours set = open all day
  const open = toMinutes(shop.openTime);
  const close = toMinutes(shop.closeTime);
  if (open === close) return true;
  const t = localMinutes(now, shop.timezone || "Asia/Kolkata");
  return open < close ? t >= open && t < close : t >= open || t < close;
}

/** Human text like "Opens at 10:00" for a closed shop. */
export function closedMessage(shop: Pick<ShopRules, "isOpen" | "openTime" | "timezone"> & { closedDates?: string | null; holidayNote?: string | null }, now = new Date()): string {
  if (shop.isOpen && isHoliday(shop, now)) return shop.holidayNote?.trim() || "Closed today for a holiday";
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

// ---------- orders for later (pre-orders) ----------
export interface PreorderShop extends Pick<ShopRules, "isOpen" | "openTime" | "closeTime" | "timezone"> {
  preorderDays: number;
  prepMinutes: number;
  closedDates?: string | null;
}
const startOfLocalDay = (day: string, timezone: string) => {
  // local midnight as an instant: UTC midnight minus the zone's offset (India / Gulf have no daylight saving)
  const utcMidnight = new Date(`${day}T00:00:00Z`);
  const lm = localMinutes(utcMidnight, timezone); // local clock at UTC midnight = the offset
  const offset = lm > 12 * 60 ? lm - 24 * 60 : lm;
  return new Date(utcMidnight.getTime() - offset * 60_000);
};
const SLOT = 30; // minutes between time choices

/** Earliest allowed time for an order: prep time (or the longest advance notice of its items). */
export const earliestFor = (shop: { prepMinutes: number }, leadHours = 0, now = new Date()) =>
  new Date(now.getTime() + Math.max(shop.prepMinutes, leadHours * 60) * 60_000);

/** Time choices for the next `preorderDays` days: [{ day: "2026-12-12", times: ISO[] }]. */
export function preorderSlots(shop: PreorderShop, now = new Date(), leadHours = 0) {
  if (shop.preorderDays <= 0) return [];
  const tz = shop.timezone || "Asia/Kolkata";
  const earliest = earliestFor(shop, leadHours, now).getTime();
  const out: { day: string; times: string[] }[] = [];
  const holidays = holidayDates(shop);
  for (let i = 0; i <= shop.preorderDays; i++) {
    const day = localDay(new Date(now.getTime() + i * 86_400_000), tz);
    if (holidays.includes(day) || out.some((d) => d.day === day)) continue;
    const midnight = startOfLocalDay(day, tz).getTime();
    const times: string[] = [];
    for (let m = 0; m < 24 * 60; m += SLOT) {
      const t = midnight + m * 60_000;
      if (t < earliest) continue;
      const hoursOk = shop.openTime && shop.closeTime ? withinHours(shop, m) : m >= 8 * 60 && m < 22 * 60; // no hours set: 8 am – 10 pm
      if (hoursOk) times.push(new Date(t).toISOString());
    }
    if (times.length) out.push({ day, times });
  }
  return out;
}

/** Why a requested pre-order time isn't allowed (null = fine). */
export function scheduleProblem(shop: PreorderShop, when: Date, leadHours = 0, now = new Date()): string | null {
  if (shop.preorderDays <= 0) return "This shop doesn't take orders for later.";
  if (Number.isNaN(when.getTime())) return "Choose a valid date and time.";
  if (when.getTime() < earliestFor(shop, leadHours, now).getTime() - 60_000) {
    return leadHours > 0 ? `Some items need ${leadHours} hours' notice. Choose a later time.` : "That time is too soon. Choose a later time.";
  }
  if (when.getTime() > now.getTime() + (shop.preorderDays + 1) * 86_400_000) return `You can order up to ${shop.preorderDays} days ahead.`;
  if (holidayDates(shop).includes(localDay(when, shop.timezone))) return "The shop is closed on that day.";
  const m = localMinutes(when, shop.timezone || "Asia/Kolkata");
  const hoursOk = shop.openTime && shop.closeTime ? withinHours(shop, m) : m >= 8 * 60 && m < 22 * 60;
  if (!hoursOk) return "The shop is closed at that time. Choose a time within opening hours.";
  return null;
}
