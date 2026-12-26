import { Badge } from "@/components/ui/status";
import { BOOKING_LABEL, BOOKING_TONE, CLAIM_LABEL, CLAIM_TONE, VISIT_LABEL, VISIT_TONE } from "@/features/bookings/labels";
import { formatPaise } from "@/lib/format";

export const VisitBadge = ({ status }: { status: string }) => <Badge tone={VISIT_TONE[status] ?? "neutral"}>{VISIT_LABEL[status] ?? status}</Badge>;
export const BookingBadge = ({ status }: { status: string }) => <Badge tone={BOOKING_TONE[status] ?? "neutral"}>{BOOKING_LABEL[status] ?? status}</Badge>;
export const ClaimBadge = ({ status }: { status: string }) => <Badge tone={CLAIM_TONE[status] ?? "neutral"}>{CLAIM_LABEL[status] ?? status}</Badge>;

/** Exact rupee amount for finance views, always two decimals, Indian digit grouping. */
export function exactInr(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return "Not set";
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return `${sign}₹${new Intl.NumberFormat("en-IN").format(rupees)}.${frac}`;
}

export const priceLabel = (paise: number | null) => (paise === null ? "Price on request" : formatPaise(paise));
