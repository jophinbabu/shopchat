/** Daily sales summary helpers (pure functions, unit-tested). */

/** "YYYY-MM-DD" for an instant in a given time zone. */
export function localDate(t: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
}

/** Offset of the time zone from UTC at instant t, in ms. */
function tzOffset(t: number, timezone: string): number {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(t));
  const g = (k: string) => Number(p.find((x) => x.type === k)?.value);
  return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - Math.floor(t / 1000) * 1000;
}

/** UTC start/end instants of a local calendar day. */
export function dayRange(date: string, timezone: string): { from: Date; to: Date } {
  const [y, m, d] = date.split("-").map(Number);
  const start = (yy: number, mm: number, dd: number) => {
    const guess = Date.UTC(yy, mm - 1, dd);
    let t = guess - tzOffset(guess, timezone);
    t = guess - tzOffset(t, timezone);
    return t;
  };
  return { from: new Date(start(y, m, d)), to: new Date(start(y, m, d + 1)) };
}

interface OrderLike {
  status: string;
  paymentStatus: string;
  fulfilment: string;
  total: number;
  createdAt: Date;
  items: { name: string; qty: number; unitPrice: number }[];
}

export function summarize(orders: OrderLike[], timezone: string) {
  const valid = orders.filter((o) => o.status !== "cancelled");
  const revenue = round(valid.reduce((s, o) => s + o.total, 0));
  const items = new Map<string, { qty: number; revenue: number }>();
  for (const o of valid) for (const i of o.items) {
    const cur = items.get(i.name) ?? { qty: 0, revenue: 0 };
    cur.qty += i.qty;
    cur.revenue = round(cur.revenue + i.qty * i.unitPrice);
    items.set(i.name, cur);
  }
  const byHour = Array.from({ length: 24 }, () => 0);
  for (const o of valid) {
    const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" }).format(o.createdAt));
    byHour[h] += 1;
  }
  return {
    orders: valid.length,
    cancelled: orders.length - valid.length,
    open: orders.filter((o) => ["new", "accepted", "ready", "out_for_delivery"].includes(o.status)).length,
    revenue,
    average: valid.length ? round(revenue / valid.length) : 0,
    paid: round(valid.filter((o) => o.paymentStatus === "paid").reduce((s, o) => s + o.total, 0)),
    delivery: valid.filter((o) => o.fulfilment === "delivery").length,
    pickup: valid.filter((o) => o.fulfilment !== "delivery").length,
    topItems: [...items.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue).slice(0, 5),
    byHour,
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

/** CSV for accountants / Excel. */
export function ordersCsv(orders: (OrderLike & { code: string; customerName: string; customerPhone: string; address: string | null; subtotal: number; deliveryFee: number })[], timezone: string) {
  const head = ["Date", "Time", "Order", "Customer", "Phone", "Type", "Address", "Items", "Subtotal", "Delivery fee", "Total", "Status", "Payment"];
  const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: timezone, ...o }).format(d);
  const rows = orders.map((o) => [
    fmt(o.createdAt, { year: "numeric", month: "2-digit", day: "2-digit" }),
    fmt(o.createdAt, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
    o.code, o.customerName, `+${o.customerPhone}`, o.fulfilment, o.address ?? "",
    o.items.map((i) => `${i.qty} x ${i.name}`).join("; "),
    o.subtotal, o.deliveryFee, o.total, o.status, o.paymentStatus,
  ]);
  const esc = (v: unknown) => {
    let s = String(v ?? "");
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // stop Excel formula injection
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [head, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
}
