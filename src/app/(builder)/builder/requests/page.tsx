import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { PageHeader } from "@/components/partner/ui";
import { RequestStatusBadge } from "@/components/builder/ui";
import { one, orNotFound } from "@/features/builder-portal/page-utils";
import { REQUEST_STATUSES, STATUS_LABEL } from "@/features/builder-portal/schema";
import { formatDateIST } from "@/lib/format";
import { requireBuilder } from "@/server/auth/session";
import { listBuilderRequests } from "@/server/services/builder-portal";

export const metadata: Metadata = { title: "My requests" };
export const dynamic = "force-dynamic";

export default async function BuilderRequestsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireBuilder();
  const status = one((await searchParams).status);
  const items = await orNotFound(listBuilderRequests(actor, { status }));
  return (
    <>
      <PageHeader title="My requests" intro="Updates, inventory changes and milestones you sent for review, and what our team decided." />
      <form method="get" className="mb-5 flex flex-wrap items-end gap-3">
        <label className="space-y-1.5 text-sm font-medium">
          <span>Status</span>
          <select name="status" defaultValue={status ?? ""} className="block min-h-11 border border-border-strong bg-surface px-3 text-[15px]">
            <option value="">All</option>
            {REQUEST_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </label>
        <button type="submit" className={buttonClass({ variant: "outline" })}>Filter</button>
      </form>
      {items.length === 0 ? (
        <EmptyState title="No requests" body={status ? "No request has this status." : "Propose a project update or request an inventory change to get started."} action={<Link href="/builder/projects" className={buttonClass({ variant: "outline" })}>Go to projects</Link>} />
      ) : (
        <ul className="divide-y divide-border border border-border bg-surface">
          {items.map((r) => (
            <li key={r.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{r.kindLabel}</p>
                <RequestStatusBadge status={r.status} />
              </div>
              <p className="text-sm text-muted">{r.projectName} · {r.summary}</p>
              <p className="text-xs text-muted">Sent {formatDateIST(r.createdAt)}{r.reviewedAt ? ` · decided ${formatDateIST(r.reviewedAt)}` : ""}</p>
              {r.status === "REJECTED" && <p className="mt-2 border-l-2 border-danger pl-3 text-sm">{r.reviewNote ? `Reason: ${r.reviewNote}` : "No reason was given. Contact your relationship manager."}</p>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
