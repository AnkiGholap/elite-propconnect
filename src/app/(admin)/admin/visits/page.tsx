import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/auth/session";
import { listVisitsStaff } from "@/server/services/visits";
import { Pagination, PageHeader } from "@/components/admin/page";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/status";
import { VisitBadge } from "@/components/bookings/status";
import { VisitActions } from "@/components/visits/visit-actions";
import { OUTCOME_LABEL, VISIT_STATUSES } from "@/features/visits/schema";
import { VISIT_LABEL } from "@/features/bookings/labels";
import { one } from "@/features/partners/page-utils";
import { formatDateTimeIST } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Site visits" };
export const dynamic = "force-dynamic";

export default async function VisitsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const actor = await requirePermission("visit:manage", "/admin/visits");
  const status = VISIT_STATUSES.find((s) => s === one(sp.status));
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const data = await listVisitsStaff(actor, { status, page });
  const href = (p: number) => `/admin/visits?${new URLSearchParams({ ...(status ? { status } : {}), page: String(p) })}`;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Site visits" }]}
        title="Site visits"
        description="Requested, scheduled and completed visits. Times are shown in IST. No location is tracked."
        actions={<Link href="/admin/visits/new" className={buttonClass()}>Request a visit</Link>}
      />
      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {[undefined, ...VISIT_STATUSES].map((s) => (
          <Link key={s ?? "all"} href={s ? `/admin/visits?status=${s}` : "/admin/visits"} aria-current={s === status ? "true" : undefined} className={cn("inline-flex min-h-11 items-center border px-3 text-sm", s === status ? "border-burgundy bg-burgundy text-white" : "border-border-strong hover:bg-surface-2")}>
            {s ? VISIT_LABEL[s] : "All"}
          </Link>
        ))}
      </nav>

      {data.items.length === 0 ? (
        <EmptyState title={status ? "No visits with this status" : "No site visits yet"} body={status ? "Try another status." : "Visits requested by partners or staff appear here."} />
      ) : (
        <ul className="space-y-4">
          {data.items.map((v) => (
            <li key={v.id} className="border border-border bg-surface p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-display text-2xl">{v.leadName}</p>
                  <p className="text-sm text-muted">{v.projectName}</p>
                </div>
                <VisitBadge status={v.status} />
              </div>
              <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs uppercase tracking-wider text-muted">{v.status === "REQUESTED" ? "Preferred time" : "Scheduled for"}</dt>
                  <dd>{v.scheduledAt ? formatDateTimeIST(v.scheduledAt) : "Not set"}</dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-muted">Outcome</dt>
                  <dd>{v.outcome ? (OUTCOME_LABEL[v.outcome as keyof typeof OUTCOME_LABEL] ?? v.outcome) : "Not recorded"}</dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-muted">Customer link</dt>
                  <dd>{v.linkActive ? "Active" : "None"}</dd>
                </div>
              </dl>
              {v.feedback && <p className="mt-3 whitespace-pre-line text-sm"><span className="text-muted">Feedback: </span>{v.feedback}</p>}
              <div className="mt-4">
                <VisitActions visitId={v.id} status={v.status} scheduledAt={v.scheduledAt ? v.scheduledAt.toISOString() : null} canClose={v.canClose} base="/api/admin" />
              </div>
              <details className="mt-4 text-sm">
                <summary className="min-h-11 cursor-pointer py-2 font-medium">History ({v.events.length})</summary>
                <ol className="mt-2 space-y-1 border-l border-border-strong pl-4">
                  {v.events.map((e) => (
                    <li key={e.id}><span className="font-medium">{e.kind.replace("_", " ")}</span> · {formatDateTimeIST(e.createdAt)}{e.note ? ` · ${e.note}` : ""}</li>
                  ))}
                </ol>
              </details>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={data.page} pageCount={data.pageCount} total={data.total} hrefFor={href} />
    </>
  );
}
