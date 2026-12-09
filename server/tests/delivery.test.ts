import { describe, expect, it } from "vitest";
import { directionsUrl, estimateArrival, isValidPoint, roadKm, straightKm, travelMinutes } from "../src/lib/geo.js";
import { applyShopRules, deliveryFeeFor, RuleError } from "../src/lib/shopRules.js";
import { extractMessages } from "../src/lib/whatsapp.js";

const kochiMGRoad = { lat: 9.9667, lng: 76.2833 };
const edappally = { lat: 10.0261, lng: 76.3125 };

describe("geo", () => {
  it("measures distance between two places", () => {
    expect(straightKm(kochiMGRoad, edappally)).toBeCloseTo(7.3, 0);
    expect(roadKm(kochiMGRoad, edappally)).toBeCloseTo(9.5, 0);
    expect(roadKm(kochiMGRoad, kochiMGRoad)).toBe(0);
  });
  it("estimates ride time by vehicle", () => {
    expect(travelMinutes(11, "bike")).toBe(30);
    expect(travelMinutes(3, "cycle")).toBe(15);
    expect(travelMinutes(0.2, "bike")).toBe(3); // minimum
  });
  it("validates points and builds a maps link", () => {
    expect(isValidPoint({ lat: 0, lng: 0 })).toBe(false);
    expect(isValidPoint({ lat: 95, lng: 10 })).toBe(false);
    expect(directionsUrl(edappally)).toContain("destination=10.0261,76.3125");
  });
  it("estimates arrival", () => {
    const now = new Date("2026-12-09T10:00:00Z");
    const created = new Date("2026-12-09T09:55:00Z");
    const o = { status: "accepted", fulfilment: "delivery", createdAt: created, outForDeliveryAt: null, distanceKm: 4.4 };
    expect(estimateArrival(o, 15, "bike", now)!.minutes).toBe(22); // 5 min ago + 15 prep + 12 ride
    const out = { ...o, status: "out_for_delivery", outForDeliveryAt: new Date("2026-12-09T09:58:00Z") };
    expect(estimateArrival(out, 15, "bike", now)!.minutes).toBe(10);
    expect(estimateArrival({ ...o, status: "completed" }, 15, "bike", now)).toBeNull();
  });
});

describe("distance delivery rules", () => {
  const shop = {
    isOpen: true, openTime: null, closeTime: null, timezone: "Asia/Kolkata", pickupEnabled: true, deliveryEnabled: true,
    deliveryFee: 20, freeDeliveryAbove: 500, minOrder: 0, lat: kochiMGRoad.lat, lng: kochiMGRoad.lng, deliveryRadiusKm: 5, feePerKm: 8,
  };
  it("charges base + per km, rounded up", () => {
    expect(deliveryFeeFor(shop, "delivery", 200, 3.2)).toBe(20 + 26);
    expect(deliveryFeeFor(shop, "delivery", 600, 3.2)).toBe(0);
  });
  it("needs a location and blocks orders outside the radius", () => {
    expect(() => applyShopRules(shop, "delivery", 200, null)).toThrow(/share your delivery location/);
    expect(() => applyShopRules(shop, "delivery", 200, 9.5)).toThrow(RuleError);
    expect(applyShopRules(shop, "delivery", 200, 3.2).total).toBe(246);
    expect(applyShopRules(shop, "pickup", 200, null).total).toBe(200);
  });
});

describe("whatsapp location messages", () => {
  it("reads a shared location", () => {
    const body = { entry: [{ changes: [{ value: { messages: [{ from: "919876543210", type: "location", location: { latitude: 10.02, longitude: 76.31, name: "Lulu Mall" } }] } }] }] };
    expect(extractMessages(body)[0].location).toEqual({ lat: 10.02, lng: 76.31, address: "Lulu Mall" });
  });
});
