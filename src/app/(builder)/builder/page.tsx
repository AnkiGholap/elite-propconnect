import type { Metadata } from "next";
import Link from "next/link";
import { Badge, EmptyState, Notice } from "@/components/ui/status";
import { Card, PageHeader, TextLink } from "@/components/partner/ui";
import { RequestStatusBadge, UNIT_STATUS_LABEL } from "@/components/builder/ui";
import { orNotFound } from "@/features/builder-portal/page-utils";
import { formatDateIST, formatDateTimeIST } from "@/lib/format";
import { requireBuilder } from "@/server/auth/session";
import { builderDashboard } from "@/server/services/builder-portal";

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

function Stat({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link href={href} className="block border border-border bg-surface p-4 hover:border-border-strong">
      <p className="font-display text-4xl tabular-nums">{value}</p>
      <p className="mt-1 text-sm text-muted">{label}</p>
    </Link>
  );
}

export default async function BuilderDashboardPage() {
  const actor = await requireBuilder();
  const d = await orNotFound(builderDashboard(actor));
  const idle = d.bookingsToConfirm.length === 0 && d.visitsToClose.length === 0 && d.rejectedRequests.length === 0;
  return (
    <>
      <PageHeader eyebrow={d.builderNames.join(", ")} title="Dashboard" intro="Your projects, referred buyers and the items that need a decision from you." />

      {d.counts.projects === 0 && <div className="mb-6"><Notice tone="info">No projects are linked to your organisation yet. Your relationship manager will add them.</Notice></div>}

      <section aria-label="Summary" className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Projects" value={d.counts.projects} href="/builder/projects" />
        <Stat label="Referred leads" value={d.counts.leads} href="/builder/leads" />
        <Stat label="Upcoming visits" value={d.counts.upcomingVisits} href="/builder/visits" />
        <Stat label="Bookings to confirm" value={d.counts.bookingsAwaiting} href="/builder/bookings" />
        <Stat label="Requests in review" value={d.counts.pendingRequests} href="/builder/requests" />
      </section>

      <h2 className="mb-3 font-display text-2xl">Next actions</h2>
      {idle ? (
        <EmptyState title="Nothing needs your attention" body="New bookings to confirm and any request decisions will appear here." />
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {d.bookingsToConfirm.length > 0 && (
            <Card title="Bookings awaiting your confirmation" action={<TextLink href="/builder/bookings">Open</TextLink>}>
              <ul className="divide-y divide-border">
                {d.bookingsToConfirm.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span><span className="font-medium">{b.reference}</span><span className="block text-xs text-muted">{b.projectName}</span></span>
                    {b.holdExpiresAt && <Badge tone="warning">Hold ends {formatDateTimeIST(b.holdExpiresAt)}</Badge>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {d.visitsToClose.length > 0 && (
            <Card title="Visits awaiting an outcome" action={<TextLink href="/builder/visits">Open</TextLink>}>
              <ul className="divide-y divide-border">
                {d.visitsToClose.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span><span className="font-medium">{v.firstName}</span><span className="block text-xs text-muted">{v.projectName}</span></span>
                    <span className="text-sm text-muted">{v.scheduledAt ? formatDateTimeIST(v.scheduledAt) : ""}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {d.rejectedRequests.length > 0 && (
            <Card title="Requests that were not approved" className="border-danger/40" action={<TextLink href="/builder/requests">All requests</TextLink>}>
              <ul className="divide-y divide-border">
                {d.rejectedRequests.map((r) => (
                  <li key={r.id} className="py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{r.kindLabel}</span>
                      <RequestStatusBadge status={r.status} />
                    </div>
                    <p className="text-xs text-muted">{r.projectName} · {r.summary}</p>
                    {r.reviewNote && <p className="mt-1 text-sm">Reason: {r.reviewNote}</p>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      <h2 className="mb-3 mt-10 font-display text-2xl">Inventory across your projects</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(["AVAILABLE", "HOLD", "BOOKED", "UNAVAILABLE"] as const).map((k) => (
          <div key={k} className="border border-border bg-surface p-4">
            <p className="font-display text-3xl tabular-nums">{d.unitCounts[k]}</p>
            <p className="text-sm text-muted">{UNIT_STATUS_LABEL[k]}</p>
          </div>
        ))}
      </div>
      <p className="mt-6 text-xs text-muted">Updated {formatDateIST(new Date())}. Commission claims open for your projects: {d.counts.openClaims}.</p>
    </>
  );
}
