import { describe, expect, it } from "vitest";
import { firstNameOf, maskPhone } from "@/features/builder-portal/mask";
import { inventoryRequestSchema, milestoneRequestSchema, projectUpdateSchema, reviewDecisionSchema } from "@/features/builder-portal/schema";

describe("buyer masking", () => {
  it("keeps only the country prefix and last four digits", () => {
    expect(maskPhone("+919876543210")).toBe("+91 ******3210");
    expect(maskPhone("9876543210")).toBe("+91 ******3210");
    expect(maskPhone("+1 415 555 0132")).toBe("+1 ******0132");
    expect(maskPhone("98765")).toBe("Not provided");
    expect(maskPhone(null)).toBe("Not provided");
  });

  it("returns the first name only", () => {
    expect(firstNameOf("  Rahul Kumar Sharma ")).toBe("Rahul");
    expect(firstNameOf("")).toBe("Buyer");
    expect(firstNameOf(undefined)).toBe("Buyer");
  });
});

describe("request payload schemas", () => {
  it("accepts a partial project update and rejects empty or unknown fields", () => {
    expect(projectUpdateSchema.safeParse({ tagline: "Hello" }).success).toBe(true);
    expect(projectUpdateSchema.safeParse({}).success).toBe(false);
    expect(projectUpdateSchema.safeParse({ slug: "x" }).success).toBe(false);
    expect(projectUpdateSchema.safeParse({ privateNotes: "x" }).success).toBe(false);
    expect(projectUpdateSchema.safeParse({ possessionDate: "2027-13" }).success).toBe(false);
    expect(projectUpdateSchema.safeParse({ possessionDate: "Dec 2027" }).success).toBe(false);
  });

  it("rejects inverted price ranges", () => {
    expect(projectUpdateSchema.safeParse({ configurations: [{ label: "2 BHK", priceMinPaise: 10, priceMaxPaise: 5 }] }).success).toBe(false);
    expect(projectUpdateSchema.safeParse({ configurations: [{ label: "2 BHK", priceMinPaise: 5, priceMaxPaise: 10 }] }).success).toBe(true);
  });

  it("requires a reason for inventory requests and non-negative integer prices", () => {
    expect(inventoryRequestSchema.safeParse({ kind: "UNIT_PRICE", unitId: "u", pricePaise: 100, reason: "ok!" }).success).toBe(true);
    expect(inventoryRequestSchema.safeParse({ kind: "UNIT_PRICE", unitId: "u", pricePaise: 10.5, reason: "ok!" }).success).toBe(false);
    expect(inventoryRequestSchema.safeParse({ kind: "UNIT_PRICE", unitId: "u", pricePaise: -1, reason: "ok!" }).success).toBe(false);
    expect(inventoryRequestSchema.safeParse({ kind: "INVENTORY_STATUS", unitId: "u", status: "SOLD", reason: "ok!" }).success).toBe(false);
    expect(inventoryRequestSchema.safeParse({ kind: "INVENTORY_STATUS", unitId: "u", status: "BOOKED", reason: "" }).success).toBe(false);
  });

  it("validates milestones and review decisions", () => {
    expect(milestoneRequestSchema.safeParse({ milestone: "REGISTRATION_DONE", occurredOn: "2026-05-01" }).success).toBe(true);
    expect(milestoneRequestSchema.safeParse({ milestone: "OTHER", occurredOn: "2026-05-01" }).success).toBe(false);
    expect(milestoneRequestSchema.safeParse({ milestone: "REGISTRATION_DONE", occurredOn: "01/05/2026" }).success).toBe(false);
    expect(reviewDecisionSchema.safeParse({ decision: "APPROVE" }).success).toBe(true);
    expect(reviewDecisionSchema.safeParse({ decision: "REJECT" }).success).toBe(false);
    expect(reviewDecisionSchema.safeParse({ decision: "REJECT", note: "No" }).success).toBe(false);
    expect(reviewDecisionSchema.safeParse({ decision: "REJECT", note: "Not accurate" }).success).toBe(true);
  });
});
