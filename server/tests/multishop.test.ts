import { describe, expect, it } from "vitest";
import { normalizePhone } from "../src/routes/auth.js";

describe("multi-shop helpers", () => {
  it("normalizes owner phone numbers", () => {
    expect(normalizePhone("98765 43210")).toBe("919876543210");
    expect(normalizePhone("+91 98765-43210")).toBe("919876543210");
    expect(normalizePhone("09876543210")).toBe("919876543210");
    expect(normalizePhone("971 50 123 4567")).toBe("971501234567");
  });
});
