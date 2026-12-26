import { describe, expect, it } from "vitest";
import { contactKeyOf, contactKeysOf, normalizeEmail, normalizePhone } from "@/features/public/contact-key";

describe("contact key normalisation", () => {
  it("defaults bare 10-digit numbers to +91", () => {
    expect(normalizePhone("98765 43210")).toBe("919876543210");
    expect(normalizePhone("098765-43210")).toBe("919876543210");
  });
  it("keeps explicit country codes", () => {
    expect(normalizePhone("+91 98765 43210")).toBe("919876543210");
    expect(normalizePhone("0091 9876543210")).toBe("919876543210");
    expect(normalizePhone("+44 7700 900123")).toBe("447700900123");
  });
  it("rejects implausible numbers", () => {
    expect(normalizePhone("123")).toBeNull();
    expect(normalizePhone("abc")).toBeNull();
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone("+91 1234567890")).toBeNull();
  });
  it("lowercases and validates email", () => {
    expect(normalizeEmail("  Jane.Doe@Example.COM ")).toBe("jane.doe@example.com");
    expect(normalizeEmail("not-an-email")).toBeNull();
  });
  it("prefers phone over email for the key", () => {
    expect(contactKeyOf({ phone: "9876543210", email: "a@b.co" })).toBe("919876543210");
    expect(contactKeyOf({ email: "A@B.co" })).toBe("a@b.co");
    expect(contactKeyOf({})).toBeNull();
    expect(contactKeysOf({ phone: "9876543210", email: "a@b.co" })).toEqual(["919876543210", "a@b.co"]);
  });
});
