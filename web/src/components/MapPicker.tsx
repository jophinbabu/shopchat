import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { currentPosition, type Point } from "../geo";

/** SVG map pin: "you" (brand colour) or "shop" (dark, with a small store glyph). */
const pin = (kind: string, size = 34) => {
  const fill = kind === "shop" ? "#111827" : "var(--brand, #0f7b6c)";
  const html = `<svg width="${size}" height="${size}" viewBox="0 0 24 24"><path d="M12 22s-7-6.4-7-12a7 7 0 0 1 14 0c0 5.6-7 12-7 12Z" fill="${fill}" stroke="#fff" stroke-width="1.5"/><circle cx="12" cy="10" r="2.6" fill="#fff"/></svg>`;
  return L.divIcon({ className: "map-pin", html, iconSize: [size, size], iconAnchor: [size / 2, size] });
};

/**
 * Map with a draggable pin (OpenStreetMap). Tap the map or drag the pin to set the spot.
 * `shop` shows the shop on the map; `radiusKm` draws the delivery area.
 */
export default function MapPicker({ value, onChange, shop, radiusKm, height = 240, locateLabel = "Use my current location", autoLocate = false }: {
  value: Point | null;
  onChange: (p: Point) => void;
  shop?: Point | null;
  radiusKm?: number | null;
  height?: number;
  locateLabel?: string;
  autoLocate?: boolean;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!el.current || map.current) return;
    const start = value ?? shop ?? { lat: 10.0, lng: 76.3 }; // Kerala by default
    const m = L.map(el.current, { zoomControl: true, attributionControl: true }).setView([start.lat, start.lng], value || shop ? 15 : 7);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
    if (shop) {
      L.marker([shop.lat, shop.lng], { icon: pin("shop", 30), interactive: false }).addTo(m);
      if (radiusKm) L.circle([shop.lat, shop.lng], { radius: (radiusKm / 1.3) * 1000, color: "#128c7e", weight: 1, fillOpacity: 0.06 }).addTo(m);
    }
    m.on("click", (e: L.LeafletMouseEvent) => onChangeRef.current({ lat: round(e.latlng.lat), lng: round(e.latlng.lng) }));
    map.current = m;
    setTimeout(() => m.invalidateSize(), 50); // sheets animate open
    return () => { m.remove(); map.current = null; marker.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // keep the pin in sync with `value`
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!value) { marker.current?.remove(); marker.current = null; return; }
    if (!marker.current) {
      marker.current = L.marker([value.lat, value.lng], { draggable: true, icon: pin("you") }).addTo(m);
      marker.current.on("dragend", () => {
        const p = marker.current!.getLatLng();
        onChangeRef.current({ lat: round(p.lat), lng: round(p.lng) });
      });
    } else marker.current.setLatLng([value.lat, value.lng]);
    if (!m.getBounds().contains([value.lat, value.lng])) m.setView([value.lat, value.lng], Math.max(m.getZoom(), 15));
  }, [value]);

  async function locate() {
    setBusy(true);
    setError("");
    try {
      const p = await currentPosition();
      const rounded = { lat: round(p.lat), lng: round(p.lng) };
      onChangeRef.current(rounded);
      map.current?.setView([rounded.lat, rounded.lng], 17);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { if (autoLocate && !value) locate(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  return (
    <div>
      <button type="button" className="btn small light" onClick={locate} disabled={busy} style={{ marginBottom: 8 }}>
        {busy ? "Finding you…" : locateLabel}
      </button>
      <div ref={el} className="map" style={{ height }} />
      <small className="muted">Drag the pin or tap the map to set the exact spot.</small>
      {error && <div className="notice" style={{ marginTop: 6 }}>{error}</div>}
    </div>
  );
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
