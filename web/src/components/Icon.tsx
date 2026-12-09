// Line icons (24px grid, 1.8 stroke) – one consistent set instead of emojis.
const P: Record<string, string> = {
  bag: "M6 7h12l1 13H5L6 7Z M9 7V6a3 3 0 0 1 6 0v1",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2V3Z M9 8h6 M9 12h6 M9 16h3",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 7v5l3 2",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z M20 20l-4-4",
  x: "M6 6l12 12 M18 6 6 18",
  chevronRight: "M9 6l6 6-6 6",
  chevronLeft: "M15 6l-6 6 6 6",
  chevronDown: "M6 9l6 6 6-6",
  phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z",
  message: "M4 5h16v11H9l-5 4V5Z",
  pin: "M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z M12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  store: "M4 9l1.5-5h13L20 9 M4 9v11h16V9 M4 9h16 M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0 M10 20v-5h4v5",
  scooter: "M5 17.5a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M15 17.5a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M9 17.5h4.5L16 7h3 M16.5 9.5 17 15.5 M4 14h6.5l1.5 3.5",
  bike: "M3 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M15 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M6 17l3-6h6l3 6 M9 11 8 8H6 M15 11l-1-4h3 M9 11l3 6h3",
  cycle: "M3 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M15 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M6 17l4-8h5l3 8 M12 17l-2-8 M8 7h4 M15 9l-1-3h2",
  car: "M5 16V11l2-5h10l2 5v5H5Z M5 11h14 M7.5 16v2 M16.5 16v2 M8 13.5h.01 M16 13.5h.01",
  walk: "M13 4a1.5 1.5 0 1 0 0-.01 M10 21l2-6 3 3v3 M9 12l2-4 4 2 2 3 M11 8l-3 1-1 3",
  wallet: "M4 7h15v12H4V7Z M4 7l11-3v3 M15 13h2",
  cash: "M3 7h18v10H3V7Z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z M6 10v.01 M18 14v.01",
  upi: "M7 3h10v18H7V3Z M11 18h2",
  check: "M5 12l5 5 9-10",
  checkCircle: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M8 12l3 3 5-6",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2Z M10 20a2 2 0 0 0 4 0",
  bellOff: "M6 16V11a6 6 0 0 1 9-5.2 M18 11v5l2 2H8 M10 20a2 2 0 0 0 4 0 M4 4l16 16",
  printer: "M7 9V3h10v6 M7 18H4v-8h16v8h-3 M7 14h10v7H7v-7Z",
  refresh: "M20 12a8 8 0 1 1-2.3-5.6L20 8 M20 3v5h-5",
  plus: "M12 5v14 M5 12h14",
  minus: "M5 12h14",
  edit: "M4 20h4L19 9l-4-4L4 16v4Z M13 7l4 4",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13",
  up: "M12 19V5 M6 11l6-6 6 6",
  down: "M12 5v14 M6 13l6 6 6-6",
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4v-9Z",
  chart: "M4 20V4 M4 20h16 M8 16v-5 M12 16V8 M16 16v-3",
  box: "M4 7l8-4 8 4v10l-8 4-8-4V7Z M4 7l8 4 8-4 M12 11v10",
  tag: "M3 12V4h8l10 10-8 8L3 12Z M7.5 7.5h.01",
  users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M2 21a7 7 0 0 1 14 0 M16 3.5a4 4 0 0 1 0 7.5 M18 14a6 6 0 0 1 4 7",
  qr: "M4 4h6v6H4V4Z M14 4h6v6h-6V4Z M4 14h6v6H4v-6Z M14 14h2v2h-2z M18 18h2v2h-2z M14 18h2 M18 14h2",
  camera: "M4 8h3l2-3h6l2 3h3v11H4V8Z M12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z",
  logout: "M15 4h4v16h-4 M10 8l-4 4 4 4 M6 12h10",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 11v5 M12 8h.01",
  alert: "M12 4 2.5 20h19L12 4Z M12 10v4 M12 17h.01",
  zap: "M13 3 5 13h6l-1 8 8-10h-6l1-8Z",
  pause: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M10 9v6 M14 9v6",
  download: "M12 4v11 M7 10l5 5 5-5 M5 20h14",
  external: "M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6",
  repeat: "M4 12V9a3 3 0 0 1 3-3h12 M16 3l3 3-3 3 M20 12v3a3 3 0 0 1-3 3H5 M8 21l-3-3 3-3",
  note: "M5 4h14v12l-4 4H5V4Z M15 20v-4h4 M9 9h6 M9 13h4",
  navigation: "M12 2 19 21l-7-4-7 4 7-19Z",
  dot: "M12 12h.01",
  menu: "M4 7h16 M4 12h16 M4 17h16",
  calendar: "M4 6h16v14H4V6Z M4 10h16 M8 3v4 M16 3v4",
  trend: "M3 17l6-6 4 4 8-8 M15 7h6v6",
};

export type IconName = keyof typeof P;

export default function Icon({ name, size = 18, className, strokeWidth = 1.8, title }: { name: IconName; size?: number; className?: string; strokeWidth?: number; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" className={`icon ${className ?? ""}`} aria-hidden={title ? undefined : true} role={title ? "img" : undefined}>
      {title && <title>{title}</title>}
      {P[name].split(" M").map((d, i) => <path key={i} d={i === 0 ? d : `M${d}`} />)}
    </svg>
  );
}

export const VEHICLE_ICON_NAME: Record<string, IconName> = { bike: "bike", scooter: "scooter", cycle: "cycle", car: "car", walk: "walk" };
