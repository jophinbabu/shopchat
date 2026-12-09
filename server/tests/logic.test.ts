import { describe, expect, it } from "vitest";
import { priceCart, PricingError, orderCode } from "../src/lib/pricing.js";
import { matchItem, parseOwnerCommand } from "../src/lib/commands.js";
import { parseMenuDraft } from "../src/lib/menuParse.js";
import { extractMessages } from "../src/lib/whatsapp.js";
import { upiLink } from "../src/lib/upi.js";

const catalog = [
  { id: 1, name: "Samosa", price: 30, isAvailable: true, variants: [] },
  {
    id: 2,
    name: "Chicken Biryani",
    price: 140,
    isAvailable: true,
    variants: [
      { id: 10, name: "Half", price: 140 },
      { id: 11, name: "Full", price: 220 },
    ],
  },
  { id: 3, name: "Cold Coffee", price: 60, isAvailable: false, variants: [] },
];

describe("priceCart", () => {
  it("prices items and variants from the catalog", () => {
    const r = priceCart([{ itemId: 1, qty: 2 }, { itemId: 2, variantId: 11, qty: 1 }], catalog);
    expect(r.total).toBe(280);
    expect(r.lines[1].name).toBe("Chicken Biryani (Full)");
  });
  it("rejects out-of-stock items, missing variants, bad quantities and unknown items", () => {
    expect(() => priceCart([{ itemId: 3, qty: 1 }], catalog)).toThrow(PricingError);
    expect(() => priceCart([{ itemId: 2, qty: 1 }], catalog)).toThrow(/Choose an option/);
    expect(() => priceCart([{ itemId: 1, qty: 0 }], catalog)).toThrow(PricingError);
    expect(() => priceCart([{ itemId: 99, qty: 1 }], catalog)).toThrow(PricingError);
    expect(() => priceCart([], catalog)).toThrow(PricingError);
  });
  it("makes 4-character codes without confusing characters", () => {
    for (let i = 0; i < 50; i++) expect(orderCode()).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
  });
});

describe("owner commands", () => {
  it("parses commands", () => {
    expect(parseOwnerCommand("out chicken biryani")).toEqual({ kind: "out", query: "chicken biryani" });
    expect(parseOwnerCommand("IN  Samosa")).toEqual({ kind: "in", query: "samosa" });
    expect(parseOwnerCommand("price porotta 15")).toEqual({ kind: "price", query: "porotta", price: 15 });
    expect(parseOwnerCommand("orders")).toEqual({ kind: "orders" });
    expect(parseOwnerCommand("Hi")).toBeNull();
  });
  it("matches items by partial name", () => {
    expect(matchItem("biryani", catalog)?.id).toBe(2);
    expect(matchItem("cold", catalog)?.id).toBe(3);
    expect(matchItem("pizza", catalog)).toBeNull();
  });
});

describe("AI menu draft parsing", () => {
  it("cleans prices, keeps variants and drops rows without prices", () => {
    const raw = '```json\n[{"name":"Porotta","category":"Breads","price":"₹ 15"},{"name":"Biryani","variants":[{"name":"Half","price":"140"},{"name":"Full","price":220}]},{"name":"Unknown item"}]\n```';
    const items = parseMenuDraft(raw);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ name: "Porotta", category: "Breads", price: 15 });
    expect(items[1].variants).toEqual([{ name: "Half", price: 140 }, { name: "Full", price: 220 }]);
  });
  it("returns an empty list for garbage", () => {
    expect(parseMenuDraft("sorry, I cannot read this")).toEqual([]);
  });
});

describe("WhatsApp webhook payloads", () => {
  it("extracts text and button replies", () => {
    const body = {
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ wa_id: "911", profile: { name: "Anu" } }],
                messages: [
                  { from: "911", type: "text", text: { body: "Hi" } },
                  { from: "911", type: "interactive", interactive: { button_reply: { id: "VIEW_MENU" } } },
                ],
              },
            },
          ],
        },
      ],
    };
    expect(extractMessages(body)).toEqual([
      { from: "911", name: "Anu", text: "Hi" },
      { from: "911", name: "Anu", buttonId: "VIEW_MENU" },
    ]);
  });
});

describe("UPI link", () => {
  it("builds a upi:// link with the amount", () => {
    const link = upiLink({ upiId: "shop@okicici", payeeName: "Demo Shop", amount: 470, note: "Order SR8M" });
    expect(link).toContain("upi://pay?");
    expect(link).toContain("pa=shop%40okicici");
    expect(link).toContain("am=470.00");
  });
});

import { openNow, applyShopRules, RuleError, deliveryFeeFor } from "../src/lib/shopRules.js";
import { imageType } from "../src/lib/uploads.js";

describe("shop rules", () => {
  const base = { isOpen: true, openTime: "09:00", closeTime: "22:00", timezone: "Asia/Kolkata" };
  // 2026-12-09 10:00 IST = 04:30 UTC
  const at = (utc: string) => new Date(`2026-12-09T${utc}:00Z`);

  it("respects opening hours in the shop's time zone", () => {
    expect(openNow(base, at("04:30"))).toBe(true); // 10:00 IST
    expect(openNow(base, at("03:00"))).toBe(false); // 08:30 IST
    expect(openNow(base, at("16:30"))).toBe(false); // 22:00 IST
  });
  it("handles hours past midnight", () => {
    const late = { ...base, openTime: "18:00", closeTime: "02:00" };
    expect(openNow(late, at("19:30"))).toBe(true); // 01:00 IST
    expect(openNow(late, at("06:30"))).toBe(false); // 12:00 IST
  });
  it("manual switch and empty hours", () => {
    expect(openNow({ ...base, isOpen: false }, at("04:30"))).toBe(false);
    expect(openNow({ ...base, openTime: null, closeTime: null }, at("20:00"))).toBe(true);
  });
  const rules = {
    isOpen: true, openTime: null, closeTime: null, timezone: "Asia/Kolkata",
    pickupEnabled: true, deliveryEnabled: true, deliveryFee: 30, freeDeliveryAbove: 500, minOrder: 100,
  };
  it("adds delivery fee, free above threshold, none for pickup", () => {
    expect(applyShopRules(rules, "delivery", 200)).toEqual({ subtotal: 200, deliveryFee: 30, total: 230 });
    expect(applyShopRules(rules, "delivery", 500).deliveryFee).toBe(0);
    expect(deliveryFeeFor(rules, "pickup", 200)).toBe(0);
  });
  it("enforces minimum order and disabled modes", () => {
    expect(() => applyShopRules(rules, "pickup", 80)).toThrow(RuleError);
    expect(() => applyShopRules({ ...rules, deliveryEnabled: false }, "delivery", 200)).toThrow(/does not deliver/);
  });
});

describe("upload type check", () => {
  it("detects images by content, rejects others", () => {
    expect(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe("jpg");
    expect(imageType(Buffer.from("89504e470d0a1a0a0000", "hex"))).toBe("png");
    expect(imageType(Buffer.from("<html><script>alert(1)</script>"))).toBeNull();
  });
});
