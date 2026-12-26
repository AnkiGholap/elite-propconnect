export const LEAD_STATUSES = ["NEW", "CONTACTED", "QUALIFIED", "SITE_VISIT", "NEGOTIATION", "BOOKED", "LOST"] as const;
export type LeadStatusValue = (typeof LEAD_STATUSES)[number];

export const LEAD_STATUS_LABEL: Record<LeadStatusValue, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  SITE_VISIT: "Site visit",
  NEGOTIATION: "Negotiation",
  BOOKED: "Booked",
  LOST: "Lost",
};

const FORWARD: Record<LeadStatusValue, LeadStatusValue[]> = {
  NEW: ["CONTACTED", "LOST"],
  CONTACTED: ["QUALIFIED", "LOST"],
  QUALIFIED: ["SITE_VISIT", "LOST"],
  SITE_VISIT: ["NEGOTIATION", "LOST"],
  NEGOTIATION: ["BOOKED", "LOST"],
  BOOKED: [],
  LOST: [],
};

/** A booking is confirmed by the brokerage/builder, so partners can never set BOOKED or reopen a lead. */
const STAFF_ONLY: LeadStatusValue[] = ["BOOKED"];
const STAFF_REOPEN: Partial<Record<LeadStatusValue, LeadStatusValue[]>> = { LOST: ["CONTACTED"] };

export type StatusActorKind = "partner" | "staff";

export function allowedTransitions(from: LeadStatusValue, kind: StatusActorKind): LeadStatusValue[] {
  const next = [...FORWARD[from], ...(kind === "staff" ? (STAFF_REOPEN[from] ?? []) : [])];
  return kind === "partner" ? next.filter((s) => !STAFF_ONLY.includes(s)) : next;
}

export const canTransition = (from: LeadStatusValue, to: LeadStatusValue, kind: StatusActorKind) =>
  allowedTransitions(from, kind).includes(to);
