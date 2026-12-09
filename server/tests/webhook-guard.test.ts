import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { firstTime, validSignature } from "../src/routes/webhook.js";
import { extractMessages } from "../src/lib/whatsapp.js";

describe("webhook guards", () => {
  const body = Buffer.from('{"hello":"meta"}');
  const sig = "sha256=" + createHmac("sha256", "s3cret").update(body).digest("hex");
  it("accepts Meta's signature and rejects others", () => {
    expect(validSignature(body, sig, "s3cret")).toBe(true);
    expect(validSignature(body, sig, "other")).toBe(false);
    expect(validSignature(Buffer.from('{"hello":"fake"}'), sig, "s3cret")).toBe(false);
    expect(validSignature(body, undefined, "s3cret")).toBe(false);
    expect(validSignature(body, "sha256=abc", "s3cret")).toBe(false);
  });
  it("handles a re-sent message only once", () => {
    expect(firstTime("wamid.A1")).toBe(true);
    expect(firstTime("wamid.A1")).toBe(false);
    expect(firstTime("wamid.B2")).toBe(true);
    expect(firstTime(undefined)).toBe(true);
  });
  it("keeps the message id", () => {
    const m = extractMessages({ entry: [{ changes: [{ value: { messages: [{ id: "wamid.X", from: "91", type: "text", text: { body: "hi" } }] } }] }] });
    expect(m[0].id).toBe("wamid.X");
  });
});
