import { describe, expect, it } from "vitest";
import { isUnitStale } from "@/features/bookings/labels";
import { bookingActionSchema, bookingRequestSchema } from "@/features/bookings/schema";
import { canVisitTransition, visitActionSchema, visitNextStatuses } from "@/features/visits/schema";
import { istRange, parseReportFilters } from "@/features/finance/filters";

describe("stale inventory rule", () => {
  const now = new Date("2026-01-10T12:00:00Z");
  it("flags statuses older than the threshold", () => {
    expect(isUnitStale(new Date("2026-01-07T11:59:00Z"), 72, now)).toBe(true);
    expect(isUnitStale(new Date("2026-01-07T12:00:00Z"), 72, now)).toBe(false);
    expect(isUnitStale(new Date("2026-01-10T11:00:00Z"), 72, now)).toBe(false);
  });
});

describe("booking input validation", () => {
  it("requires a builder reference to confirm and a reason to reject", () => {
    expect(bookingActionSchema.safeParse({ action: "confirm", confirmationReference: "ab" }).success).toBe(false);
    expect(bookingActionSchema.safeParse({ action: "confirm", confirmationReference: "BLD-123" }).success).toBe(true);
    expect(bookingActionSchema.safeParse({ action: "reject", reason: "" }).success).toBe(false);
  });
  it("rejects fractional or non-positive prices", () => {
    expect(bookingRequestSchema.safeParse({ leadId: "l", unitId: "u", agreedPricePaise: 10.5 }).success).toBe(false);
    expect(bookingRequestSchema.safeParse({ leadId: "l", unitId: "u", agreedPricePaise: 0 }).success).toBe(false);
    expect(bookingRequestSchema.safeParse({ leadId: "l", unitId: "u", agreedPricePaise: 5_00_00_000 }).success).toBe(true);
  });
});

describe("visit status machine", () => {
  it("only allows the documented moves", () => {
    expect(canVisitTransition("REQUESTED", "SCHEDULED")).toBe(true);
    expect(canVisitTransition("REQUESTED", "COMPLETED")).toBe(false);
    expect(canVisitTransition("SCHEDULED", "RESCHEDULED")).toBe(true);
    expect(canVisitTransition("RESCHEDULED", "RESCHEDULED")).toBe(true);
    expect(visitNextStatuses("COMPLETED")).toEqual([]);
    expect(visitNextStatuses("CANCELLED")).toEqual([]);
    expect(visitNextStatuses("NO_SHOW")).toEqual([]);
  });
  it("requires an outcome to complete and an ISO time to schedule", () => {
    expect(visitActionSchema.safeParse({ action: "complete" }).success).toBe(false);
    expect(visitActionSchema.safeParse({ action: "complete", outcome: "INTERESTED" }).success).toBe(true);
    expect(visitActionSchema.safeParse({ action: "schedule", scheduledAt: "tomorrow" }).success).toBe(false);
    expect(visitActionSchema.safeParse({ action: "schedule", scheduledAt: "2030-01-01T10:00:00+05:30" }).success).toBe(true);
  });
});

describe("report filters", () => {
  it("converts IST days to a UTC interval", () => {
    const r = istRange("2026-03-01", "2026-03-01");
    expect(r.gte?.toISOString()).toBe("2026-02-28T18:30:00.000Z");
    expect(r.lt?.toISOString()).toBe("2026-03-01T18:30:00.000Z");
  });
  it("drops blank and invalid filter values", () => {
    expect(parseReportFilters({ from: "", to: "2026-02-01", source: "BOGUS" })).toEqual({});
    expect(parseReportFilters({ from: "2026-01-01", to: "2026-02-01", source: "PARTNER" })).toEqual({ from: "2026-01-01", to: "2026-02-01", source: "PARTNER" });
  });
});
