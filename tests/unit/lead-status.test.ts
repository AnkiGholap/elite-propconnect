import { describe, expect, it } from "vitest";
import { LEAD_STATUSES, allowedTransitions, canTransition } from "@/features/crm/status";
import { statusChangeSchema } from "@/features/crm/schema";

describe("lead status transition matrix", () => {
  it("allows the forward path for partners", () => {
    expect(canTransition("NEW", "CONTACTED", "partner")).toBe(true);
    expect(canTransition("CONTACTED", "QUALIFIED", "partner")).toBe(true);
    expect(canTransition("QUALIFIED", "SITE_VISIT", "partner")).toBe(true);
    expect(canTransition("SITE_VISIT", "NEGOTIATION", "partner")).toBe(true);
  });
  it("blocks skipping and going backwards", () => {
    expect(canTransition("NEW", "QUALIFIED", "partner")).toBe(false);
    expect(canTransition("QUALIFIED", "CONTACTED", "partner")).toBe(false);
    expect(canTransition("NEGOTIATION", "NEW", "staff")).toBe(false);
  });
  it("allows LOST from every open stage", () => {
    for (const s of ["NEW", "CONTACTED", "QUALIFIED", "SITE_VISIT", "NEGOTIATION"] as const) expect(canTransition(s, "LOST", "partner")).toBe(true);
  });
  it("reserves BOOKED for staff", () => {
    expect(canTransition("NEGOTIATION", "BOOKED", "partner")).toBe(false);
    expect(canTransition("NEGOTIATION", "BOOKED", "staff")).toBe(true);
  });
  it("makes BOOKED terminal and lets only staff reopen LOST", () => {
    expect(allowedTransitions("BOOKED", "staff")).toEqual([]);
    expect(allowedTransitions("LOST", "partner")).toEqual([]);
    expect(allowedTransitions("LOST", "staff")).toEqual(["CONTACTED"]);
  });
  it("never allows a self transition", () => {
    for (const s of LEAD_STATUSES) expect(canTransition(s, s, "staff")).toBe(false);
  });
});

describe("status change schema", () => {
  it("requires a reason for LOST", () => {
    expect(statusChangeSchema.safeParse({ status: "LOST" }).success).toBe(false);
    expect(statusChangeSchema.safeParse({ status: "LOST", reason: "  " }).success).toBe(false);
    expect(statusChangeSchema.safeParse({ status: "LOST", reason: "Bought elsewhere" }).success).toBe(true);
  });
  it("does not require a reason otherwise", () => expect(statusChangeSchema.safeParse({ status: "CONTACTED" }).success).toBe(true));
});
