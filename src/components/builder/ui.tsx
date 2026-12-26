import { Badge } from "@/components/ui/status";
import { KIND_LABEL, STATUS_LABEL, type RequestKind, type RequestStatus } from "@/features/builder-portal/schema";

const TONE = { PENDING: "warning", APPROVED: "success", REJECTED: "danger" } as const;

export const RequestStatusBadge = ({ status }: { status: RequestStatus }) => <Badge tone={TONE[status]}>{STATUS_LABEL[status]}</Badge>;
export const KindLabel = ({ kind }: { kind: RequestKind }) => <>{KIND_LABEL[kind]}</>;

export const PROJECT_STATUS_LABEL: Record<string, string> = { DRAFT: "In preparation", IN_REVIEW: "In review", APPROVED: "Approved", PUBLISHED: "Live", ARCHIVED: "Archived" };

export const UNIT_STATUS_TONE = { AVAILABLE: "success", HOLD: "warning", BOOKED: "info", UNAVAILABLE: "neutral" } as const;
export const UNIT_STATUS_LABEL: Record<string, string> = { AVAILABLE: "Available", HOLD: "On hold", BOOKED: "Booked", UNAVAILABLE: "Unavailable" };

export function ScopeNotice() {
  return <p className="text-xs text-muted">Buyer details are limited to a first name and a masked phone number. Full contact details stay with the sales office.</p>;
}
