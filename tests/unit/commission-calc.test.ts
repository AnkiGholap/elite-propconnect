import { describe, expect, it } from "vitest";
import { applyBps, computeCommissionPaise, paiseToRupeeString } from "@/features/commissions/calc";
import { milestonesSchema, ruleCreateSchema } from "@/features/commissions/schema";

describe("commission rounding (BigInt, half up)", () => {
  it("computes exact amounts without rounding", () => {
    expect(computeCommissionPaise(10_000_000_00n, 200)).toBe(20_000_000n);
    expect(computeCommissionPaise(0n, 500)).toBe(0n);
  });

  it("rounds half up at exactly .5 paise", () => {
    expect(applyBps(25n, 200)).toBe(1n);
    expect(applyBps(75n, 200)).toBe(2n);
    expect(applyBps(24n, 200)).toBe(0n);
  });

  it("rounds down below half and up above half", () => {
    expect(applyBps(1_234_567n, 175)).toBe(21_605n);
    expect(applyBps(9_999n, 1)).toBe(1n);
  });

  it("stays exact beyond Number.MAX_SAFE_INTEGER", () => {
    const basis = 9_007_199_254_740_993n;
    expect(applyBps(basis, 10_000)).toBe(basis);
    expect(applyBps(basis, 5_000)).toBe(4_503_599_627_370_497n);
  });

  it("rejects negative basis and non-integer bps", () => {
    expect(() => applyBps(-1n, 100)).toThrow(RangeError);
    expect(() => applyBps(100n, 1.5)).toThrow(RangeError);
    expect(() => applyBps(100n, -1)).toThrow(RangeError);
  });

  it("formats paise as rupee strings", () => {
    expect(paiseToRupeeString(12345n)).toBe("123.45");
    expect(paiseToRupeeString(5)).toBe("0.05");
    expect(paiseToRupeeString(-250n)).toBe("-2.50");
  });
});

describe("rule schemas", () => {
  it("requires milestone shares to total 100%", () => {
    expect(milestonesSchema.safeParse([{ name: "Plinth", shareBps: 4000 }, { name: "Slab", shareBps: 6000 }]).success).toBe(true);
    expect(milestonesSchema.safeParse([{ name: "Plinth", shareBps: 4000 }]).success).toBe(false);
  });

  it("ties milestones to the milestone trigger only", () => {
    const base = { projectId: "p1", name: "Standard", rateBps: 200 };
    expect(ruleCreateSchema.safeParse({ ...base, trigger: "BOOKING" }).success).toBe(true);
    expect(ruleCreateSchema.safeParse({ ...base, trigger: "MILESTONE" }).success).toBe(false);
    expect(ruleCreateSchema.safeParse({ ...base, trigger: "BOOKING", milestones: [{ name: "A", shareBps: 10000 }] }).success).toBe(false);
    expect(ruleCreateSchema.safeParse({ ...base, trigger: "MILESTONE", milestones: [{ name: "A", shareBps: 10000 }] }).success).toBe(true);
    expect(ruleCreateSchema.safeParse({ ...base, rateBps: 0, trigger: "BOOKING" }).success).toBe(false);
  });
});
