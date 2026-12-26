export type Tone = "neutral" | "info" | "warning" | "success" | "danger";

export const projectName = (draft: unknown): string => {
  const n = (draft as { name?: unknown } | null)?.name;
  return typeof n === "string" && n ? n : "Untitled project";
};

export const VISIT_LABEL: Record<string, string> = {
  REQUESTED: "Requested",
  SCHEDULED: "Scheduled",
  RESCHEDULED: "Rescheduled",
  CANCELLED: "Cancelled",
  COMPLETED: "Completed",
  NO_SHOW: "No-show",
};
export const VISIT_TONE: Record<string, Tone> = {
  REQUESTED: "info",
  SCHEDULED: "success",
  RESCHEDULED: "warning",
  CANCELLED: "neutral",
  COMPLETED: "success",
  NO_SHOW: "danger",
};

export const BOOKING_LABEL: Record<string, string> = {
  REQUESTED: "Requested",
  HELD: "Held",
  BUILDER_CONFIRMED: "Builder confirmed",
  CANCELLED: "Cancelled",
  EXPIRED: "Hold expired",
  REJECTED: "Rejected",
};
export const BOOKING_TONE: Record<string, Tone> = {
  REQUESTED: "info",
  HELD: "warning",
  BUILDER_CONFIRMED: "success",
  CANCELLED: "neutral",
  EXPIRED: "neutral",
  REJECTED: "danger",
};

export const CLAIM_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  INVOICED: "Invoiced",
  PAID: "Paid",
  REVERSED: "Reversed",
};
export const CLAIM_TONE: Record<string, Tone> = {
  DRAFT: "neutral",
  SUBMITTED: "info",
  APPROVED: "success",
  REJECTED: "danger",
  INVOICED: "warning",
  PAID: "success",
  REVERSED: "danger",
};

export const BOOKING_NO_PAYMENT_COPY =
  "ElitePropConnect does not collect payments or hold money for bookings. A hold only reserves the unit while the builder confirms; token amounts and payments are handled directly between the buyer and the builder.";

export const PAYOUT_COPY = "The platform moves no money. Payout records are reconciliation entries of payments made outside the platform.";
export const TAX_COPY = "Tax treatment is pending professional confirmation. The rate shown is a configurable placeholder and is not tax advice.";

export function isUnitStale(statusUpdatedAt: Date | string, staleHours: number, now = new Date()): boolean {
  return now.getTime() - new Date(statusUpdatedAt).getTime() > staleHours * 3_600_000;
}
