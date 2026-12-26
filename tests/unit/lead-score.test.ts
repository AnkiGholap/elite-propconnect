import { describe, expect, it } from "vitest";
import { computeLeadScore, type ScoreInput } from "@/features/crm/score";
import { escapeCsvCell, toSafeCsv } from "@/features/crm/csv";
import { createLeadSchema, LEAD_CONSENT_VERSION } from "@/features/crm/schema";

const base: ScoreInput = { hasPhone: false, hasEmail: false, projectInterestCount: 0, hasBudget: false, hasConfiguration: false, hasLocationPreference: false, timeline: null, status: "NEW" };

describe("computeLeadScore", () => {
  it("is zero for an empty enquiry", () => expect(computeLeadScore(base)).toBe(0));
  it("adds only documented factors", () => {
    expect(computeLeadScore({ ...base, hasPhone: true })).toBe(15);
    expect(computeLeadScore({ ...base, hasPhone: true, hasEmail: true, projectInterestCount: 1 })).toBe(35);
    expect(computeLeadScore({ ...base, timeline: "IMMEDIATE" })).toBe(20);
  });
  it("rises with pipeline progress and is capped at 100", () => {
    const full: ScoreInput = { hasPhone: true, hasEmail: true, projectInterestCount: 3, hasBudget: true, hasConfiguration: true, hasLocationPreference: true, timeline: "IMMEDIATE", status: "NEGOTIATION" };
    expect(computeLeadScore({ ...full, status: "NEW" })).toBeLessThan(computeLeadScore(full));
    expect(computeLeadScore({ ...full, status: "BOOKED" })).toBeLessThanOrEqual(100);
  });
});

describe("csv formula escaping", () => {
  it("prefixes dangerous leading characters", () => {
    for (const v of ["=1+1", "+cmd", "-1", "@SUM(A1)", "\tx", "\rx"]) expect(escapeCsvCell(v)).toBe(`'${v}`);
    expect(escapeCsvCell("Asha")).toBe("Asha");
    expect(escapeCsvCell(null)).toBe("");
  });
  it("applies to every cell of the output", () => {
    const csv = toSafeCsv(["name", "phone"], [{ name: "=HYPERLINK(\"http://x\")", phone: "+919876543210" }]);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'+919876543210");
  });
});

describe("create lead schema", () => {
  const ok = { name: "Asha Rao", phone: "9876543210", consent: true, consentTextVersion: LEAD_CONSENT_VERSION };
  it("requires consent", () => {
    expect(createLeadSchema.safeParse({ ...ok, consent: false }).success).toBe(false);
    expect(createLeadSchema.safeParse({ ...ok, consent: undefined }).success).toBe(false);
    expect(createLeadSchema.safeParse(ok).success).toBe(true);
  });
  it("requires the current consent text version", () => expect(createLeadSchema.safeParse({ ...ok, consentTextVersion: "old" }).success).toBe(false));
  it("requires a phone or an email", () => expect(createLeadSchema.safeParse({ ...ok, phone: "" }).success).toBe(false));
  it("rejects an inverted budget range", () => {
    const r = createLeadSchema.safeParse({ ...ok, preferences: { budgetMinPaise: 200, budgetMaxPaise: 100 } });
    expect(r.success).toBe(false);
  });
});
