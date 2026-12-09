import { describe, expect, it } from "vitest";
import { periodRange, periodReport } from "../src/lib/reports.js";
import { applyShopRules, effectivePrep, isDeliveryPaused } from "../src/lib/shopRules.js";

describe("periodRange", () => {
  it("weeks start on Monday", () => {
    expect(periodRange("week", "2026-12-09")).toMatchObject({ start: "2026-12-07", end: "2026-12-14" });
    expect(periodRange("week", "2026-12-07", -1)).toMatchObject({ start: "2026-11-30", end: "2026-12-07" });
  });
  it("months are calendar months, across years", () => {
    expect(periodRange("month", "2026-12-09")).toMatchObject({ start: "2026-12-01", end: "2027-01-01", label: "December 2026" });
    expect(periodRange("month", "2026-01-15", -1)).toMatchObject({ start: "2025-12-01", end: "2026-01-01" });
  });
});

describe("periodReport", () => {
  const o = (day: string, total: number, phone: string, status = "completed") => ({
    status, paymentStatus: "paid", fulfilment: "pickup", total, customerPhone: phone, paymentMethod: "cash",
    createdAt: new Date(`${day}T06:00:00Z`), items: [{ name: "Tea", qty: 1, unitPrice: total }],
  });
  it("totals, days, change and new vs returning", () => {
    const r = periodReport(
      [o("2026-12-07", 100, "1"), o("2026-12-08", 200, "2"), o("2026-12-08", 50, "3", "cancelled")],
      [o("2026-12-01", 150, "1")],
      periodRange("week", "2026-12-09"), "Asia/Kolkata", new Set(["1"]),
    );
    expect(r.revenue).toBe(300);
    expect(r.orders).toBe(2);
    expect(r.cancelled).toBe(1);
    expect(r.days).toHaveLength(7);
    expect(r.days[1]).toMatchObject({ date: "2026-12-08", revenue: 200 });
    expect(r.change.revenue).toBe(100);
    expect(r).toMatchObject({ customers: 2, newCustomers: 1, returningCustomers: 1 });
    expect(r.busiestDay?.date).toBe("2026-12-08");
  });
});

describe("busy mode", () => {
  const base = { prepMinutes: 20, busyExtraMinutes: 25, timezone: "Asia/Kolkata", deliveryPausedUntil: null as Date | null, busyUntil: new Date(Date.now() + 60_000) };
  it("adds extra prep time only while busy", () => {
    expect(effectivePrep(base)).toBe(45);
    expect(effectivePrep({ ...base, busyUntil: new Date(Date.now() - 1) })).toBe(20);
  });
  it("blocks delivery while paused", () => {
    const paused = { ...base, deliveryPausedUntil: new Date(Date.now() + 3600_000) };
    expect(isDeliveryPaused(paused)).toBe(true);
    const shop = { isOpen: true, pickupEnabled: true, deliveryEnabled: true, deliveryFee: 0, freeDeliveryAbove: null, minOrder: 0, deliveryRadiusKm: null, feePerKm: 0, openTime: null, closeTime: null, timezone: "Asia/Kolkata", deliveryPausedUntil: paused.deliveryPausedUntil } as any;
    expect(() => applyShopRules(shop, "delivery", 100, null)).toThrow(/paused/);
    expect(() => applyShopRules(shop, "pickup", 100, null)).not.toThrow();
  });
});
