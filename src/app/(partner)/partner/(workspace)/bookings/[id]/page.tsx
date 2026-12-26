import type { Metadata } from "next";
import { Notice } from "@/components/ui/status";
import { Card, DefinitionList, PageHeader } from "@/components/partner/ui";
import { BookingActions } from "@/components/bookings/booking-actions";
import { DocumentUpload } from "@/components/bookings/document-upload";
import { BookingBadge, priceLabel } from "@/components/bookings/status";
import { BOOKING_NO_PAYMENT_COPY } from "@/features/bookings/labels";
import { orNotFound } from "@/features/partners/page-utils";
import { formatDateTimeIST } from "@/lib/format";
import { requirePartner } from "@/server/auth/session";
import { getPartnerBooking } from "@/server/services/bookings";

export const metadata: Metadata = { title: "Booking" };
export const dynamic = "force-dynamic";

const KIND: Record<string, string> = { held: "Hold placed", confirmed: "Confirmed by builder", rejected: "Not accepted", cancelled: "Cancelled", expired: "Hold expired", document_added: "Document added" };

export default async function PartnerBookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePartner();
  const b = await orNotFound(getPartnerBooking(actor, id));
  const active = b.status === "HELD" || b.status === "BUILDER_CONFIRMED";
  return (
    <>
      <PageHeader eyebrow="Booking" title={b.reference} intro={`${b.projectName}${b.unit ? ` · Unit ${b.unit.code}` : ""}`} action={<BookingBadge status={b.status} />} />
      <div className="mb-5"><Notice tone="info">{BOOKING_NO_PAYMENT_COPY}</Notice></div>
      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-5">
          <Card title="Status">
            {b.status === "HELD" && b.holdExpiresAt && <p className="mb-4 text-sm">The hold lasts until <strong>{formatDateTimeIST(b.holdExpiresAt)}</strong>. If the builder has not confirmed by then, the unit is released.</p>}
            {b.status === "BUILDER_CONFIRMED" && <p className="mb-4 text-sm">The builder confirmed this booking{b.builderReference ? ` (reference ${b.builderReference})` : ""}.</p>}
            <BookingActions bookingId={b.id} status={b.status} canConfirm={false} canManage={false} base="/api/partner" />
          </Card>
          <Card title="History">
            <ol className="space-y-3 border-l border-border-strong pl-5 text-sm">
              {b.events.map((e) => (
                <li key={e.id} className="relative">
                  <span aria-hidden className="absolute -left-[25px] top-1.5 size-2 rounded-full bg-burgundy" />
                  <p className="text-xs uppercase tracking-wider text-muted">{KIND[e.kind] ?? e.kind.replaceAll("_", " ")} · {formatDateTimeIST(e.createdAt)}</p>
                  {e.note && e.kind !== "confirmed" && <p className="whitespace-pre-line">{e.note}</p>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <div className="space-y-5">
          <Card title="Details">
            <DefinitionList items={[{ label: "Lead", value: b.leadName }, { label: "Price", value: priceLabel(b.agreedPricePaise) }, { label: "Unit", value: b.unit ? [b.unit.code, b.unit.tower, b.unit.configuration].filter(Boolean).join(" · ") : "" }]} />
          </Card>
          <Card title="Documents">
            {b.documents.length === 0 ? <p className="mb-4 text-sm text-muted">No documents uploaded.</p> : (
              <ul className="mb-4 space-y-2 text-sm">
                {b.documents.map((d) => (
                  <li key={d.id}>
                    <a className="underline underline-offset-2" href={`/api/partner/bookings/${b.id}/documents/${d.id}`}>{d.title}</a>
                  </li>
                ))}
              </ul>
            )}
            {active && <DocumentUpload bookingId={b.id} base="/api/partner" />}
          </Card>
        </div>
      </div>
    </>
  );
}
