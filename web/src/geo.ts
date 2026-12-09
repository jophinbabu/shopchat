// Same formulas as the server (server/src/lib/geo.ts). The server's numbers are final.
export interface Point { lat: number; lng: number }
export const VEHICLE_ICON: Record<string, string> = { bike: "🏍️", scooter: "🛵", cycle: "🚲", car: "🚗", walk: "🚶" };
export const VEHICLE_LABEL: Record<string, string> = { bike: "Motorbike", scooter: "Scooter", cycle: "Bicycle", car: "Car", walk: "On foot" };
const SPEED: Record<string, number> = { bike: 22, scooter: 20, cycle: 12, car: 18, walk: 5 };

export function roadKm(a: Point, b: Point) {
  const R = 6371, rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)) * 1.3 * 10) / 10;
}
export const travelMinutes = (km: number, vehicle = "bike") => Math.max(3, Math.round((km / (SPEED[vehicle] ?? 22)) * 60));
export const directionsUrl = (to: Point, from?: Point | null) =>
  `https://www.google.com/maps/dir/?api=1&destination=${to.lat},${to.lng}${from ? `&origin=${from.lat},${from.lng}` : ""}&travelmode=two-wheeler`;

/** "about 25–35 min" style range. */
export const minutesRange = (m: number) => (m <= 10 ? `about ${m} min` : `${Math.max(5, Math.round(m / 5) * 5 - 5)}–${Math.round(m / 5) * 5 + 5} min`);

/** Street address for a map point (OpenStreetMap Nominatim, free; light use only). */
export async function reverseGeocode(p: Point): Promise<string | null> {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=${p.lat}&lon=${p.lng}`, {
      headers: { "Accept-Language": navigator.language || "en" },
    });
    if (!res.ok) return null;
    const d = await res.json();
    const a = d.address ?? {};
    const parts = [a.house_number && a.road ? `${a.house_number} ${a.road}` : a.road, a.neighbourhood ?? a.suburb, a.city ?? a.town ?? a.village, a.postcode];
    return parts.filter(Boolean).join(", ") || d.display_name || null;
  } catch {
    return null;
  }
}

export function currentPosition(): Promise<Point> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("This phone/browser can't share location. Pick the spot on the map."));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => reject(new Error(err.code === 1 ? "Location permission was denied. Allow it in your browser settings, or pick the spot on the map." : "Couldn't get your location. Pick the spot on the map.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });
}
