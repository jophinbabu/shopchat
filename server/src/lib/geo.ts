/**
 * Distance and delivery-time estimates. Free: no map API needed.
 * Road distance ≈ straight-line distance × 1.3 (a common rule of thumb for towns and cities).
 */
export const ROAD_FACTOR = 1.3;

export type Vehicle = "bike" | "scooter" | "cycle" | "car" | "walk";
export const VEHICLES: Vehicle[] = ["bike", "scooter", "cycle", "car", "walk"];
/** Typical average speeds in city traffic, km/h. */
const SPEED: Record<Vehicle, number> = { bike: 22, scooter: 20, cycle: 12, car: 18, walk: 5 };

export interface Point { lat: number; lng: number }

export function straightKm(a: Point, b: Point): number {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Estimated road distance, rounded to 0.1 km. */
export const roadKm = (a: Point, b: Point) => Math.round(straightKm(a, b) * ROAD_FACTOR * 10) / 10;

/** Minutes to ride `km` (minimum 3 min for parking / handover). */
export const travelMinutes = (km: number, vehicle: Vehicle = "bike") =>
  Math.max(3, Math.round((km / (SPEED[vehicle] ?? SPEED.bike)) * 60));

export const isValidPoint = (p: Partial<Point> | null | undefined): p is Point =>
  !!p && typeof p.lat === "number" && typeof p.lng === "number" && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && !(p.lat === 0 && p.lng === 0);

/** Google Maps directions link (no API key needed). */
export const directionsUrl = (to: Point, from?: Point | null) =>
  `https://www.google.com/maps/dir/?api=1&destination=${to.lat},${to.lng}${from ? `&origin=${from.lat},${from.lng}` : ""}&travelmode=two-wheeler`;

interface EtaOrder {
  status: string;
  fulfilment: string;
  createdAt: Date;
  outForDeliveryAt: Date | null;
  distanceKm: number | null;
}

/**
 * When the customer can expect the order. Returns null when finished/cancelled.
 *  - pickup: ready ≈ created + prep time
 *  - delivery: created + prep + ride; once out for delivery: left at + ride
 */
export function estimateArrival(o: EtaOrder, prepMinutes: number, vehicle: Vehicle = "bike", now = new Date()) {
  if (["completed", "cancelled"].includes(o.status)) return null;
  if (o.fulfilment !== "delivery" && o.status === "ready") return null; // already ready to collect
  const ride = o.fulfilment === "delivery" ? travelMinutes(o.distanceKm ?? 3, vehicle) : 0;
  const start = o.status === "out_for_delivery" && o.outForDeliveryAt ? o.outForDeliveryAt.getTime() : o.createdAt.getTime() + prepMinutes * 60_000;
  const at = new Date(Math.max(start + ride * 60_000, now.getTime() + 2 * 60_000));
  return { at, minutes: Math.round((at.getTime() - now.getTime()) / 60_000), rideMinutes: ride };
}
