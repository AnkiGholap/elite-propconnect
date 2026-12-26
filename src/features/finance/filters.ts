import { z } from "zod";

export const REPORT_SOURCES = ["WEBSITE", "PARTNER", "META_LEAD_FORM", "GOOGLE_ADS", "WHATSAPP", "REFERRAL_LINK", "MANUAL", "IMPORT"] as const;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const id = z.string().min(1).max(40);

export const reportFiltersSchema = z.object({
  from: day.optional(),
  to: day.optional(),
  projectId: id.optional(),
  builderId: id.optional(),
  partnerId: id.optional(),
  source: z.enum(REPORT_SOURCES).optional(),
});
export type ReportFilters = z.output<typeof reportFiltersSchema>;

/** Parses a filter query string, dropping blank or invalid values. */
export function parseReportFilters(raw: Record<string, string | string[] | undefined>): ReportFilters {
  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const s = Array.isArray(v) ? v[0] : v;
    if (s && s.trim()) flat[k] = s.trim();
  }
  const r = reportFiltersSchema.safeParse(flat);
  return r.success ? r.data : {};
}

const IST_OFFSET_MS = 330 * 60_000;
/** Inclusive IST calendar-day range converted to a UTC half-open interval. */
export function istRange(from?: string, to?: string): { gte?: Date; lt?: Date } {
  const start = from ? new Date(new Date(`${from}T00:00:00.000Z`).getTime() - IST_OFFSET_MS) : undefined;
  const end = to ? new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86_400_000 - IST_OFFSET_MS) : undefined;
  return { ...(start && !Number.isNaN(start.getTime()) ? { gte: start } : {}), ...(end && !Number.isNaN(end.getTime()) ? { lt: end } : {}) };
}

export const REPORT_DEFINITIONS: { term: string; meaning: string }[] = [
  { term: "Lead funnel", meaning: "Leads created in the range, grouped by their current stage. A lead is counted once, at its latest stage." },
  { term: "Assignment SLA", meaning: "Of leads with a response deadline: met (first contacted on or before it), breached (contacted late, or past due with no contact) or pending (not yet due)." },
  { term: "Visit completion rate", meaning: "Completed visits divided by completed plus no-show visits. Requested, scheduled and cancelled visits are excluded." },
  { term: "Booking confirmation rate", meaning: "Builder-confirmed bookings divided by all decided bookings (confirmed, rejected, cancelled, expired). Held bookings are still open and excluded." },
  { term: "Gross pipeline value", meaning: "Agreed or list price of bookings currently held and not yet confirmed. It is an unconfirmed figure and is never added to confirmed value." },
  { term: "Confirmed booking value", meaning: "Agreed price of builder-confirmed bookings created in the range." },
  { term: "Commission status totals", meaning: "Claim amounts including adjustments, grouped by claim status. Payable commission is approved plus invoiced claims net of recorded payouts." },
  { term: "Time", meaning: "Filters use whole Asia/Kolkata calendar days. Stored times are UTC." },
];
