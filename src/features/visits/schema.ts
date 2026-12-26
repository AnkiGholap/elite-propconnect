import { z } from "zod";

export const VISIT_STATUSES = ["REQUESTED", "SCHEDULED", "RESCHEDULED", "CANCELLED", "COMPLETED", "NO_SHOW"] as const;
export type VisitStatusValue = (typeof VISIT_STATUSES)[number];

export const ACTIVE_VISIT_STATUSES: VisitStatusValue[] = ["REQUESTED", "SCHEDULED", "RESCHEDULED"];

const TRANSITIONS: Record<VisitStatusValue, VisitStatusValue[]> = {
  REQUESTED: ["SCHEDULED", "CANCELLED"],
  SCHEDULED: ["RESCHEDULED", "CANCELLED", "COMPLETED", "NO_SHOW"],
  RESCHEDULED: ["RESCHEDULED", "CANCELLED", "COMPLETED", "NO_SHOW"],
  CANCELLED: [],
  COMPLETED: [],
  NO_SHOW: [],
};
export const canVisitTransition = (from: VisitStatusValue, to: VisitStatusValue) => TRANSITIONS[from].includes(to);
export const visitNextStatuses = (from: VisitStatusValue) => TRANSITIONS[from];

export const VISIT_OUTCOMES = ["INTERESTED", "NEEDS_FOLLOW_UP", "WANTS_BOOKING", "NOT_INTERESTED"] as const;
export const OUTCOME_LABEL: Record<(typeof VISIT_OUTCOMES)[number], string> = {
  INTERESTED: "Interested",
  NEEDS_FOLLOW_UP: "Needs follow-up",
  WANTS_BOOKING: "Wants to book",
  NOT_INTERESTED: "Not interested",
};

export const SLOT_CONFLICT_MINUTES = 60;

const when = z.iso.datetime({ offset: true }).transform((s) => new Date(s));
const text = (max: number) => z.string().trim().max(max);

export const visitRequestSchema = z.object({
  leadId: z.string().min(1).max(40),
  projectId: z.string().min(1).max(40),
  scheduledAt: when.optional(),
  note: text(500).optional(),
});

export const visitActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("schedule"), scheduledAt: when }),
  z.object({ action: z.literal("reschedule"), scheduledAt: when, reason: text(500).optional() }),
  z.object({ action: z.literal("cancel"), reason: text(500).optional() }),
  z.object({ action: z.literal("complete"), outcome: z.enum(VISIT_OUTCOMES), feedback: text(1500).optional() }),
  z.object({ action: z.literal("no_show"), note: text(500).optional() }),
  z.object({ action: z.literal("link") }),
]);
export type VisitAction = z.output<typeof visitActionSchema>;

export const partnerVisitActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reschedule"), scheduledAt: when, reason: text(500).optional() }),
  z.object({ action: z.literal("cancel"), reason: text(500).optional() }),
  z.object({ action: z.literal("link") }),
]);
