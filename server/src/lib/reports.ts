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
    o.items.map((i) => `${i.qty} x ${i.name}${(i as { note?: string | null }).note ? ` [${(i as { note?: string | null }).note}]` : ""}`).join("; "),
    o.subtotal, o.deliveryFee, o.total, o.status, o.paymentStatus,
  ]);
  const esc = (v: unknown) => {
    let s = String(v ?? "");
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // stop Excel formula injection
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [head, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
}

// ---------- weekly / monthly reports ----------
export type Period = "week" | "month";

/** Add days to a "YYYY-MM-DD" string (calendar math, no time zones). */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Local calendar range for a week (Mon–Sun) or month containing `date`, shifted by `offset` periods. `end` is exclusive. */
export function periodRange(period: Period, date: string, offset = 0): { start: string; end: string; label: string } {
  const [y, m, d] = date.split("-").map(Number);
  if (period === "week") {
    const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Monday = 0
    const start = addDays(date, -dow + offset * 7);
    const end = addDays(start, 7);
    const f = (s: string) => new Date(s + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
    return { start, end, label: `${f(start)} – ${f(addDays(end, -1))}` };
  }
  const first = new Date(Date.UTC(y, m - 1 + offset, 1));
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  return {
    start: first.toISOString().slice(0, 10),
    end: next.toISOString().slice(0, 10),
    label: first.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }),
  };
}

type ReportOrder = OrderLike & { customerPhone: string; paymentMethod?: string };

/** Sales report for a period, compared with the previous period. `returning` = phones that ordered before the period started. */
export function periodReport(
  orders: ReportOrder[], previous: ReportOrder[], range: { start: string; end: string; label: string },
  timezone: string, returning: Set<string>,
) {
  const cur = summarize(orders, timezone);
  const prev = summarize(previous, timezone);
  const valid = orders.filter((o) => o.status !== "cancelled");
  const days: { date: string; orders: number; revenue: number }[] = [];
  for (let dte = range.start; dte < range.end; dte = addDays(dte, 1)) days.push({ date: dte, orders: 0, revenue: 0 });
  const idx = new Map(days.map((x, i) => [x.date, i]));
  for (const o of valid) {
    const i = idx.get(localDate(o.createdAt, timezone));
    if (i != null) { days[i].orders += 1; days[i].revenue = round(days[i].revenue + o.total); }
  }
  const phones = new Set(valid.map((o) => o.customerPhone));
  const ret = [...phones].filter((p) => returning.has(p)).length;
  const change = (a: number, b: number) => (b === 0 ? (a === 0 ? 0 : null) : round(((a - b) / b) * 100));
  const busiest = days.reduce<(typeof days)[number] | null>((best, x) => (x.revenue > (best?.revenue ?? 0) ? x : best), null);
  const upi = round(valid.filter((o) => o.paymentMethod === "upi").reduce((s, o) => s + o.total, 0));
  return {
    ...range,
    revenue: cur.revenue, orders: cur.orders, average: cur.average, cancelled: cur.cancelled,
    delivery: cur.delivery, pickup: cur.pickup,
    upi, cash: round(cur.revenue - upi),
    customers: phones.size, newCustomers: phones.size - ret, returningCustomers: ret,
    previous: { revenue: prev.revenue, orders: prev.orders, average: prev.average },
    change: { revenue: change(cur.revenue, prev.revenue), orders: change(cur.orders, prev.orders), average: change(cur.average, prev.average) },
    days, busiestDay: busiest,
    topItems: (() => {
      const m = new Map<string, { qty: number; revenue: number }>();
      for (const o of valid) for (const i of o.items) {
        const c = m.get(i.name) ?? { qty: 0, revenue: 0 };
        c.qty += i.qty; c.revenue = round(c.revenue + i.qty * i.unitPrice); m.set(i.name, c);
      }
      return [...m.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.revenue - a.revenue).slice(0, 10);
    })(),
    byHour: cur.byHour,
  };
}
