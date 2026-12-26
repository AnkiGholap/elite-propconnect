import type { Metadata } from "next";
import { Badge, EmptyState } from "@/components/ui/status";
import { Card, PageHeader } from "@/components/partner/ui";
import { VisitOutcomeForm } from "@/components/builder/forms";
import { ScopeNotice } from "@/components/builder/ui";
import { VisitBadge } from "@/components/bookings/status";
import { orNotFound } from "@/features/builder-portal/page-utils";
import { formatDateTimeIST } from "@/lib/format";
import { requireBuilder } from "@/server/auth/session";
import { listBuilderVisits, type BuilderVisitView } from "@/server/services/builder-portal";

export const metadata: Metadata = { title: "Site visits" };
export const dynamic = "force-dynamic";

function Row({ v }: { v: BuilderVisitView }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-4 py-3.5">
      <div className="min-w-0">
        <p className="font-medium">{v.firstName} <VisitBadge status={v.status} /></p>
        <p className="text-sm text-muted">{v.projectName} · {v.scheduledAt ? formatDateTimeIST(v.scheduledAt) : "Time to be confirmed"}</p>
        {v.reportedOutcome && <p className="mt-1"><Badge tone="info">You reported: {v.reportedOutcome.text}</Badge></p>}
      </div>
      {v.canReport && <VisitOutcomeForm visitId={v.id} who={v.firstName} />}
    </li>
  );
}

export default async function BuilderVisitsPage() {
  const actor = await requireBuilder();
  const all = await orNotFound(listBuilderVisits(actor));
  const upcoming = all.filter((v) => v.upcoming && v.status !== "CANCELLED").reverse();
  const pending = all.filter((v) => !v.upcoming && (v.status === "SCHEDULED" || v.status === "RESCHEDULED"));
  const rest = all.filter((v) => !upcoming.includes(v) && !pending.includes(v));
  return (
    <>
      <PageHeader title="Site visits" intro="Visits booked at your projects. After a visit, tell us whether it took place; the sales office closes it." />
      <div className="mb-5"><ScopeNotice /></div>
      {all.length === 0 ? (
        <EmptyState title="No site visits yet" body="Scheduled visits to your projects will appear here." />
      ) : (
        <div className="space-y-5">
          <Card title={`Upcoming (${upcoming.length})`}>{upcoming.length === 0 ? <p className="text-sm text-muted">No visits are scheduled.</p> : <ul className="divide-y divide-border">{upcoming.map((v) => <Row key={v.id} v={v} />)}</ul>}</Card>
          {pending.length > 0 && <Card title={`Awaiting outcome (${pending.length})`}><ul className="divide-y divide-border">{pending.map((v) => <Row key={v.id} v={v} />)}</ul></Card>}
          {rest.length > 0 && <Card title="Earlier visits"><ul className="divide-y divide-border">{rest.map((v) => <Row key={v.id} v={v} />)}</ul></Card>}
        </div>
      )}
    </>
  );
}
