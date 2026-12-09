import { describe, expect, it } from "vitest";
import { closedMessage, isHoliday, openNow, preorderSlots, scheduleProblem } from "../src/lib/shopRules.js";

const shop = { isOpen: true, openTime: "10:00", closeTime: "21:00", timezone: "Asia/Kolkata", preorderDays: 3, prepMinutes: 30, closedDates: "2026-12-12", holidayNote: "Closed for a family function" };
const now = new Date("2026-12-10T06:00:00Z"); // 11:30 am IST, Thursday

describe("holidays", () => {
  it("closes the shop on a holiday with its note", () => {
    const holidayNoon = new Date("2026-12-12T06:30:00Z");
    expect(isHoliday(shop, holidayNoon)).toBe(true);
    expect(openNow(shop, holidayNoon)).toBe(false);
    expect(closedMessage(shop, holidayNoon)).toBe("Closed for a family function");
    expect(openNow(shop, now)).toBe(true);
  });
});

describe("pre-order slots", () => {
  it("lists times within hours, after prep time, skipping holidays", () => {
    const slots = preorderSlots(shop, now);
    expect(slots.map((d) => d.day)).toEqual(["2026-12-10", "2026-12-11", "2026-12-13"]);
    expect(slots[0].times[0]).toBe("2026-12-10T06:30:00.000Z"); // 12:00 IST (11:30 + 30 min prep)
    expect(slots[1].times[0]).toBe("2026-12-11T04:30:00.000Z"); // 10:00 IST
    expect(slots[1].times.at(-1)).toBe("2026-12-11T15:00:00.000Z"); // 20:30 IST (last slot before 21:00)
  });
  it("respects advance notice for items like cakes", () => {
    const slots = preorderSlots(shop, now, 24);
    expect(slots[0].day).toBe("2026-12-11");
    expect(slots[0].times[0]).toBe("2026-12-11T06:00:00.000Z"); // 11:30 IST next day
  });
  it("is off when preorderDays is 0", () => expect(preorderSlots({ ...shop, preorderDays: 0 }, now)).toEqual([]));
});

describe("scheduleProblem", () => {
  const at = (iso: string, lead = 0) => scheduleProblem(shop, new Date(iso), lead, now);
  it("accepts a valid time", () => expect(at("2026-12-11T10:30:00Z")).toBeNull());
  it("rejects too soon / too far / holiday / outside hours", () => {
    expect(at("2026-12-10T06:10:00Z")).toMatch(/too soon/);
    expect(at("2026-12-11T10:30:00Z", 48)).toMatch(/48 hours/);
    expect(at("2026-12-20T10:30:00Z")).toMatch(/up to 3 days/);
    expect(at("2026-12-12T10:30:00Z")).toMatch(/closed on that day/);
    expect(at("2026-12-11T17:00:00Z")).toMatch(/opening hours/); // 22:30 IST
  });
});

import { priceCart, PricingError } from "../src/lib/pricing.js";
describe("stock counts", () => {
  const catalog = [
    { id: 1, name: "Plum cake", price: 500, isAvailable: true, stockQty: 2, leadHours: 24, variants: [] },
    { id: 2, name: "Biryani", price: 0, isAvailable: true, stockQty: 3, variants: [{ id: 7, name: "Half", price: 140 }, { id: 8, name: "Full", price: 220 }] },
    { id: 3, name: "Tea", price: 15, isAvailable: true, stockQty: null, variants: [] },
  ];
  it("allows up to the stock and reports advance notice", () => {
    const r = priceCart([{ itemId: 1, qty: 2 }, { itemId: 3, qty: 10 }], catalog);
    expect(r.total).toBe(1150);
    expect(r.leadHours).toBe(24);
  });
  it("blocks more than what's left, counting all options together", () => {
    expect(() => priceCart([{ itemId: 1, qty: 3 }], catalog)).toThrow(/Only 2 Plum cake left/);
    expect(() => priceCart([{ itemId: 2, variantId: 7, qty: 2 }, { itemId: 2, variantId: 8, qty: 2 }], catalog)).toThrow(PricingError);
  });
});
