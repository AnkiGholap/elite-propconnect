import { MIN_SCHEDULE_LEAD_MS } from "./constants";

export type PostStatusValue = "DRAFT" | "IN_REVIEW" | "APPROVED" | "SCHEDULED" | "PUBLISHING" | "PUBLISHED" | "FAILED" | "CANCELLED" | "STALE";

export const POST_TRANSITIONS: Record<PostStatusValue, PostStatusValue[]> = {
  DRAFT: ["IN_REVIEW", "CANCELLED", "STALE"],
  IN_REVIEW: ["APPROVED", "DRAFT", "CANCELLED", "STALE"],
  APPROVED: ["SCHEDULED", "DRAFT", "CANCELLED", "STALE"],
  SCHEDULED: ["PUBLISHING", "DRAFT", "CANCELLED", "STALE"],
  PUBLISHING: ["PUBLISHED", "FAILED"],
  PUBLISHED: [],
  FAILED: ["SCHEDULED", "DRAFT", "CANCELLED"],
  CANCELLED: [],
  STALE: ["DRAFT", "CANCELLED"],
};

export const canTransitionPost = (from: PostStatusValue, to: PostStatusValue) => POST_TRANSITIONS[from].includes(to);

/** Statuses in which content or schedule can still be edited. Editing an approved or scheduled post returns it to DRAFT. */
export const EDITABLE_STATUSES: PostStatusValue[] = ["DRAFT", "IN_REVIEW", "APPROVED", "SCHEDULED", "FAILED", "STALE"];
/** Statuses that a project change can invalidate. */
export const STALE_CANDIDATES: PostStatusValue[] = ["DRAFT", "IN_REVIEW", "APPROVED", "SCHEDULED"];

export type ScheduleCheck = { ok: true } | { ok: false; code: "past" | "stale" | "unapproved" | "invalid"; message: string };

export function checkSchedule(input: { at: Date; now: Date; status: PostStatusValue; staleReason: string | null; reschedule: boolean }): ScheduleCheck {
  if (Number.isNaN(input.at.getTime())) return { ok: false, code: "invalid", message: "Choose a valid date and time." };
  if (input.status === "STALE" || input.staleReason) return { ok: false, code: "stale", message: "This post is stale because the project changed. Refresh the content and get it approved again." };
  const allowed: PostStatusValue[] = input.reschedule ? ["SCHEDULED"] : ["APPROVED", "FAILED"];
  if (!allowed.includes(input.status)) return { ok: false, code: "unapproved", message: input.reschedule ? "Only scheduled posts can be rescheduled." : "Only approved posts can be scheduled." };
  if (input.at.getTime() < input.now.getTime() + MIN_SCHEDULE_LEAD_MS) return { ok: false, code: "past", message: "Choose a time at least one minute in the future." };
  return { ok: true };
}

type RowStatus = { status: PostStatusValue };

/** Post status derived from its channel rows once publishing has started. */
export function derivePostStatus(rows: RowStatus[]): PostStatusValue {
  if (rows.length === 0) return "DRAFT";
  if (rows.every((r) => r.status === "PUBLISHED")) return "PUBLISHED";
  if (rows.some((r) => r.status === "PUBLISHING")) return "PUBLISHING";
  const inFlight = rows.some((r) => r.status === "SCHEDULED");
  if (!inFlight && rows.some((r) => r.status === "FAILED")) return "FAILED";
  if (rows.every((r) => r.status === "CANCELLED")) return "CANCELLED";
  return "SCHEDULED";
}
