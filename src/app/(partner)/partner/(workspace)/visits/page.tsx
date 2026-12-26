import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/status";
import { Card, PageHeader } from "@/components/partner/ui";
import { VisitBadge } from "@/components/bookings/status";
import { VisitActions } from "@/components/visits/visit-actions";
import { OUTCOME_LABEL, VISIT_STATUSES } from "@/features/visits/schema";
import { VISIT_LABEL } from "@/features/bookings/labels";
import { one, orNotFound } from "@/features/partners/page-utils";
import { formatDateTimeIST } from "@/lib/format";
import { cn } from "@/lib/utils";
import { requirePartner } from "@/server/auth/session";
import { listPartnerVisits } from "@/server/services/visits";

export const metadata: Metadata = { title: "Site visits" };
export const dynamic = "force-dynamic";

export default async function PartnerVisitsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const status = VISIT_STATUSES.find((s) => s === one(sp.status));
  const actor = await requirePartner();
  const visits = await orNotFound(listPartnerVisits(actor, { status }));

  return (
    <>
      <PageHeader
        title="Site visits"
        intro="Request a visit for one of your leads. The sales team confirms the time, and you can reschedule or cancel here. Times are in IST."
        action={<Link href="/partner/visits/new" className={buttonClass()}>Request a visit</Link>}
      />
      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {[undefined, ...VISIT_STATUSES].map((s) => (
          <Link key={s ?? "all"} href={s ? `/partner/visits?status=${s}` : "/partner/visits"} aria-current={s === status ? "true" : undefined} className={cn("inline-flex min-h-11 items-center border px-3 text-sm", s === status ? "border-burgundy bg-burgundy text-white" : "border-border-strong hover:bg-surface-2")}>
            {s ? VISIT_LABEL[s] : "All"}
          </Link>
        ))}
      </nav>
      {visits.length === 0 ? (
        <EmptyState title={status ? "No visits with this status" : "No site visits yet"} body="Request a visit for a lead to see it here." action={<Link href="/partner/visits/new" className={buttonClass({ variant: "outline" })}>Request a visit</Link>} />
      ) : (
        <ul className="space-y-4">
          {visits.map((v) => (
            <li key={v.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-display text-2xl">{v.leadName}</p>
                    <p className="text-sm text-muted">{v.projectName}</p>
                  </div>
                  <VisitBadge status={v.status} />
                </div>
                <p className="mt-3 text-sm">
                  <span className="text-muted">{v.status === "REQUESTED" ? "Preferred time: " : "Scheduled for: "}</span>
                  {v.scheduledAt ? formatDateTimeIST(v.scheduledAt) : "To be confirmed"}
                </p>
                {v.outcome && <p className="mt-1 text-sm"><span className="text-muted">Outcome: </span>{OUTCOME_LABEL[v.outcome as keyof typeof OUTCOME_LABEL] ?? v.outcome}</p>}
                {v.feedback && <p className="mt-1 whitespace-pre-line text-sm"><span className="text-muted">Feedback: </span>{v.feedback}</p>}
                <div className="mt-4">
                  <VisitActions visitId={v.id} status={v.status} scheduledAt={v.scheduledAt ? v.scheduledAt.toISOString() : null} canClose={v.canClose} base="/api/partner" />
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
