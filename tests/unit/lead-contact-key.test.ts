import { describe, expect, it } from "vitest";
import { contactKeys, normaliseContactKey, normaliseEmail, normalisePhone } from "@/features/crm/contact-key";

describe("normalisePhone", () => {
  it("defaults bare 10-digit Indian numbers to +91", () => {
    expect(normalisePhone("98765 43210")).toBe("919876543210");
    expect(normalisePhone("098765-43210")).toBe("919876543210");
  });
  it("treats +91, 0091 and 91 forms as the same identity", () => {
    expect(normalisePhone("+91 98765 43210")).toBe("919876543210");
    expect(normalisePhone("00919876543210")).toBe("919876543210");
    expect(normalisePhone("919876543210")).toBe("919876543210");
  });
  it("keeps non-Indian numbers with an explicit country code", () => {
    expect(normalisePhone("+1 (415) 555-0132")).toBe("14155550132");
  });
  it("rejects implausible numbers", () => {
    expect(normalisePhone("12345")).toBeNull();
    expect(normalisePhone("5876543210")).toBeNull();
    expect(normalisePhone("abc")).toBeNull();
    expect(normalisePhone("")).toBeNull();
    expect(normalisePhone(null)).toBeNull();
  });
});

describe("normaliseEmail", () => {
  it("lower-cases and trims", () => expect(normaliseEmail("  Foo@Example.COM ")).toBe("foo@example.com"));
  it("rejects malformed addresses", () => {
    expect(normaliseEmail("foo")).toBeNull();
    expect(normaliseEmail("a b@c.com")).toBeNull();
  });
});

describe("normaliseContactKey", () => {
  it("prefers phone over email", () => expect(normaliseContactKey({ phone: "9876543210", email: "a@b.co" })).toBe("919876543210"));
  it("falls back to email", () => expect(normaliseContactKey({ phone: "bad", email: "A@B.co" })).toBe("a@b.co"));
  it("returns null when nothing usable", () => expect(normaliseContactKey({ phone: "", email: "" })).toBeNull());
  it("lists every identity key", () => expect(contactKeys({ phone: "9876543210", email: "A@B.co" })).toEqual(["919876543210", "a@b.co"]));
});
