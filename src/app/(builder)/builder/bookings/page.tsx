import type { Metadata } from "next";
import { Badge, EmptyState, Notice } from "@/components/ui/status";
import { Card, PageHeader } from "@/components/partner/ui";
import { BookingDecision, MilestoneForm } from "@/components/builder/forms";
import { ScopeNotice } from "@/components/builder/ui";
import { BookingBadge, priceLabel } from "@/components/bookings/status";
import { BOOKING_NO_PAYMENT_COPY } from "@/features/bookings/labels";
import { orNotFound } from "@/features/builder-portal/page-utils";
import { formatDateIST, formatDateTimeIST } from "@/lib/format";
import { requireBuilder } from "@/server/auth/session";
import { listBuilderBookings, type BuilderBookingView } from "@/server/services/builder-portal";

export const metadata: Metadata = { title: "Bookings" };
export const dynamic = "force-dynamic";

function Row({ b }: { b: BuilderBookingView }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-4 py-4">
      <div className="min-w-0">
        <p className="font-medium">{b.reference} <BookingBadge status={b.status} /></p>
        <p className="text-sm">{b.buyer.firstName} · <span className="tabular-nums">{b.buyer.phone}</span></p>
        <p className="text-xs text-muted">{b.projectName}{b.unitCode ? ` · Unit ${b.unitCode}` : ""} · {priceLabel(b.agreedPricePaise)}</p>
        {b.status === "HELD" && b.holdExpiresAt && (
          <p className="mt-1"><Badge tone={b.holdLapsed ? "danger" : "warning"}>{b.holdLapsed ? "Hold lapsed" : `Decide by ${formatDateTimeIST(b.holdExpiresAt)}`}</Badge></p>
        )}
        {b.builderReference && <p className="mt-1 text-xs text-muted">Your reference: {b.builderReference}{b.confirmedAt ? ` · confirmed ${formatDateIST(b.confirmedAt)}` : ""}</p>}
        {b.milestones.map((m) => <p key={`${m.note}-${m.at.toISOString()}`} className="mt-1 text-xs text-muted">Milestone recorded: {m.note}</p>)}
      </div>
      {b.canAct && <BookingDecision bookingId={b.id} reference={b.reference} />}
      {b.status === "BUILDER_CONFIRMED" && <MilestoneForm bookingId={b.id} reference={b.reference} />}
    </li>
  );
}

export default async function BuilderBookingsPage() {
  const actor = await requireBuilder();
  const all = await orNotFound(listBuilderBookings(actor));
  const awaiting = all.filter((b) => b.status === "HELD");
  const confirmed = all.filter((b) => b.status === "BUILDER_CONFIRMED");
  const closed = all.filter((b) => b.status !== "HELD" && b.status !== "BUILDER_CONFIRMED");
  return (
    <>
      <PageHeader title="Bookings" intro="Unit holds placed on your projects. Your confirmation is what makes a booking final." />
      <div className="mb-5 space-y-2"><Notice tone="info">{BOOKING_NO_PAYMENT_COPY}</Notice><ScopeNotice /></div>
      {all.length === 0 ? (
        <EmptyState title="No bookings yet" body="When a partner or our team holds a unit on one of your projects, it appears here for your confirmation." />
      ) : (
        <div className="space-y-5">
          <Card title={`Awaiting your confirmation (${awaiting.length})`}>
            {awaiting.length === 0 ? <p className="text-sm text-muted">No holds are waiting for you.</p> : <ul className="divide-y divide-border">{awaiting.map((b) => <Row key={b.id} b={b} />)}</ul>}
          </Card>
          {confirmed.length > 0 && <Card title={`Confirmed (${confirmed.length})`}><ul className="divide-y divide-border">{confirmed.map((b) => <Row key={b.id} b={b} />)}</ul></Card>}
          {closed.length > 0 && <Card title={`Closed (${closed.length})`}><ul className="divide-y divide-border">{closed.map((b) => <Row key={b.id} b={b} />)}</ul></Card>}
        </div>
      )}
    </>
  );
}
