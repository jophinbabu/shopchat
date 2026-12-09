import { describe, expect, it } from "vitest";
import { upiLink, UPI_ID, UPI_REF } from "../src/lib/upi.js";

describe("UPI", () => {
  it("builds a link apps can read (spaces encoded as %20, not +)", () => {
    const link = upiLink({ upiId: "demoshop@okicici", payeeName: "Demo Shop", amount: 170, note: "Order K7P2" });
    expect(link).toBe("upi://pay?pa=demoshop@okicici&pn=Demo%20Shop&am=170.00&cu=INR&tn=Order%20K7P2");
  });
  it("accepts real UPI IDs and rejects junk", () => {
    for (const ok of ["jophin@okicici", "9876543210@ybl", "shop.name-1@paytm", "a_b@upi"]) expect(UPI_ID.test(ok)).toBe(true);
    for (const bad of ["jophin", "@okicici", "jophin@", "jo phin@ok", "x@1bank"]) expect(UPI_ID.test(bad)).toBe(false);
  });
  it("accepts UPI reference numbers", () => {
    expect(UPI_REF.test("412345678901")).toBe(true);
    expect(UPI_REF.test("T2412091234567890")).toBe(true);
    expect(UPI_REF.test("123")).toBe(false);
    expect(UPI_REF.test("1234 5678")).toBe(false);
  });
});
