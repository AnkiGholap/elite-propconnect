import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/session";
import { getBookingStaff } from "@/server/services/bookings";
import { HttpError } from "@/server/security/api";
import { can } from "@/server/permissions";
import { PageHeader, Panel } from "@/components/admin/page";
import { BookingActions } from "@/components/bookings/booking-actions";
import { DocumentUpload } from "@/components/bookings/document-upload";
import { BookingBadge, ClaimBadge, exactInr } from "@/components/bookings/status";
import { Notice } from "@/components/ui/status";
import { BOOKING_NO_PAYMENT_COPY } from "@/features/bookings/labels";
import { formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Booking" };
export const dynamic = "force-dynamic";

export default async function BookingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("booking:manage", `/admin/bookings/${id}`);
  const b = await getBookingStaff(actor, id).catch((e) => {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  });
  const active = b.status === "HELD" || b.status === "BUILDER_CONFIRMED";
  const expired = b.holdLapsed;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Bookings", href: "/admin/bookings" }, { label: b.reference }]}
        title={b.reference}
        description={`${b.projectName}${b.unit ? ` · Unit ${b.unit.code}` : ""}`}
        actions={<BookingBadge status={b.status} />}
      />
      {expired && <div className="mb-4"><Notice tone="warning">The hold has lapsed and will be released by the next expiry run. It can no longer be confirmed.</Notice></div>}
      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-5">
          <Panel title="Actions">
            <BookingActions bookingId={b.id} status={b.status} canConfirm={b.permissions.confirm} canManage={can(actor, "booking:manage")} base="/api/admin" />
            <p className="mt-4 text-xs text-muted">{BOOKING_NO_PAYMENT_COPY}</p>
          </Panel>
          <Panel title="History">
            <ol className="space-y-3 border-l border-border-strong pl-5">
              {b.events.map((e) => (
                <li key={e.id} className="relative text-sm">
                  <span aria-hidden className="absolute -left-[25px] top-1.5 size-2 rounded-full bg-burgundy" />
                  <p className="text-xs uppercase tracking-wider text-muted">{e.kind.replaceAll("_", " ")} · {formatDateTimeIST(e.createdAt)}</p>
                  {e.note && <p className="whitespace-pre-line">{e.kind === "confirmed" ? `Builder reference: ${e.note}` : e.note}</p>}
                </li>
              ))}
            </ol>
          </Panel>
        </div>
        <div className="space-y-5">
          <Panel title="Details">
            <dl className="space-y-3 text-sm">
              <div><dt className="text-xs uppercase tracking-wider text-muted">Lead</dt><dd>{b.leadName}</dd></div>
              <div><dt className="text-xs uppercase tracking-wider text-muted">Partner</dt><dd>{b.partnerName ?? "Direct (no partner)"}</dd></div>
              <div><dt className="text-xs uppercase tracking-wider text-muted">Agreed price</dt><dd className="tabular-nums">{exactInr(b.agreedPricePaise)}</dd></div>
              {b.unit && <div><dt className="text-xs uppercase tracking-wider text-muted">Unit</dt><dd>{[b.unit.code, b.unit.tower, b.unit.floor !== null ? `Floor ${b.unit.floor}` : null, b.unit.configuration].filter(Boolean).join(" · ")}</dd></div>}
              {b.status === "HELD" && b.holdExpiresAt && <div><dt className="text-xs uppercase tracking-wider text-muted">Hold expires</dt><dd>{formatDateTimeIST(b.holdExpiresAt)}</dd></div>}
              {b.builderReference && <div><dt className="text-xs uppercase tracking-wider text-muted">Builder reference</dt><dd>{b.builderReference}</dd></div>}
              {b.confirmedAt && <div><dt className="text-xs uppercase tracking-wider text-muted">Confirmed</dt><dd>{formatDateTimeIST(b.confirmedAt)}</dd></div>}
            </dl>
          </Panel>
          {b.claims.length > 0 && (
            <Panel title="Commission claims">
              <ul className="space-y-2 text-sm">
                {b.claims.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2">
                    <Link href={`/admin/finance/claims/${c.id}`} className="underline-offset-2 hover:underline">{exactInr(c.amountPaise)}</Link>
                    <ClaimBadge status={c.status} />
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Panel title="Documents">
            {b.documents.length === 0 ? <p className="mb-4 text-sm text-muted">No documents uploaded.</p> : (
              <ul className="mb-4 space-y-2 text-sm">
                {b.documents.map((d) => (
                  <li key={d.id}>
                    <a className="underline underline-offset-2" href={`/api/admin/bookings/${b.id}/documents/${d.id}`}>{d.title}</a>
                    <span className="block text-xs text-muted">{formatDateTimeIST(d.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
            {active ? <DocumentUpload bookingId={b.id} base="/api/admin" /> : <p className="text-xs text-muted">Documents can be added while a booking is active.</p>}
          </Panel>
        </div>
      </div>
    </>
  );
}
