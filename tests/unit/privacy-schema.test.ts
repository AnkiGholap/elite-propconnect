import { describe, expect, it } from "vitest";
import { encodeStatus, parseStatus, publicRequestSchema, retentionSchema } from "@/features/privacy/schema";

describe("privacy schema", () => {
  it("round-trips the status encoding and tolerates unknown values", () => {
    expect(parseStatus(encodeStatus("DONE", "optout"))).toEqual({ state: "DONE", type: "optout" });
    expect(parseStatus("OPEN")).toEqual({ state: "OPEN", type: "access" });
  });
  it("requires a valid phone or email", () => {
    expect(publicRequestSchema.safeParse({ type: "access", contact: "not a contact" }).success).toBe(false);
    expect(publicRequestSchema.safeParse({ type: "deletion", contact: "a@example.com" }).success).toBe(true);
    expect(publicRequestSchema.safeParse({ type: "optout", contact: "9876543210" }).success).toBe(true);
    expect(publicRequestSchema.safeParse({ type: "other", contact: "a@example.com" }).success).toBe(false);
  });
  it("enforces the minimum retention", () => {
    expect(retentionSchema.safeParse({ retentionDays: 10 }).success).toBe(false);
    expect(retentionSchema.safeParse({ retentionDays: 365 }).success).toBe(true);
  });
});
