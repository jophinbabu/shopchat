import { describe, expect, it } from "vitest";
import { hit, resetRateLimits } from "../src/lib/rateLimit.js";
import { dayRange, localDate, ordersCsv, summarize } from "../src/lib/reports.js";
import { summaryDue } from "../src/lib/scheduler.js";
import { TEMPLATE_DEFINITIONS } from "../src/lib/templates.js";

describe("rate limit", () => {
  it("blocks after the limit and frees up after the window", () => {
    resetRateLimits();
    const t = 1_000_000;
    for (let i = 0; i < 5; i++) expect(hit("k", 5, 60_000, t + i)).toBe(true);
    expect(hit("k", 5, 60_000, t + 10)).toBe(false);
    expect(hit("k", 5, 60_000, t + 61_000)).toBe(true);
  });
});

describe("reports", () => {
  it("finds the UTC range of a local day", () => {
    const { from, to } = dayRange("2026-12-09", "Asia/Kolkata");
    expect(from.toISOString()).toBe("2026-12-08T18:30:00.000Z");
    expect(to.toISOString()).toBe("2026-12-09T18:30:00.000Z");
    expect(dayRange("2026-12-09", "Asia/Dubai").from.toISOString()).toBe("2026-12-08T20:00:00.000Z");
    expect(localDate(new Date("2026-12-08T19:00:00Z"), "Asia/Kolkata")).toBe("2026-12-09");
  });
  const order = (total: number, status = "completed", items = [{ name: "Tea", qty: 2, unitPrice: 10 }]) => ({
    status, paymentStatus: "unpaid", fulfilment: "pickup", total, createdAt: new Date("2026-12-09T06:30:00Z"), items,
  });
  it("summarizes sales, ignoring cancelled orders", () => {
    const s = summarize([order(20), order(140, "new", [{ name: "Biryani", qty: 1, unitPrice: 140 }]), order(50, "cancelled")], "Asia/Kolkata");
    expect(s).toMatchObject({ orders: 2, cancelled: 1, open: 1, revenue: 160, average: 80 });
    expect(s.topItems[0]).toEqual({ name: "Tea", qty: 2, revenue: 20 });
    expect(s.byHour[12]).toBe(2); // 06:30 UTC = 12:00 IST
  });
  it("csv escapes commas and blocks Excel formulas", () => {
    const csv = ordersCsv([{ ...order(20), code: "K7P2", customerName: "=HYPERLINK(1)", customerPhone: "91999", address: "MG Road, Kochi", subtotal: 20, deliveryFee: 0 }], "Asia/Kolkata");
    expect(csv).toContain("'=HYPERLINK(1)");
    expect(csv).toContain('"MG Road, Kochi"');
  });
});

describe("daily summary timing", () => {
  const shop = { openTime: "09:00", closeTime: "22:00", timezone: "Asia/Kolkata", lastSummaryDate: null as string | null };
  it("sends within an hour after closing, once per day", () => {
    expect(summaryDue(shop, new Date("2026-12-09T16:35:00Z"))).toBe("2026-12-09"); // 22:05 IST
    expect(summaryDue(shop, new Date("2026-12-09T15:00:00Z"))).toBeNull(); // 20:30 IST
    expect(summaryDue({ ...shop, lastSummaryDate: "2026-12-09" }, new Date("2026-12-09T16:35:00Z"))).toBeNull();
  });
  it("reports yesterday for shops open past midnight", () => {
    expect(summaryDue({ ...shop, openTime: "18:00", closeTime: "02:00" }, new Date("2026-12-09T20:40:00Z"))).toBe("2026-12-09"); // 02:10 IST on the 10th
  });
});

describe("templates", () => {
  it("never start or end with a variable (Meta rejects that)", () => {
    for (const t of TEMPLATE_DEFINITIONS) {
      const body = (t.components[0] as { text?: string }).text;
      if (!body) continue;
      expect(body.trim().startsWith("{{")).toBe(false);
      expect(body.trim().endsWith("}}")).toBe(false);
    }
  });
});
