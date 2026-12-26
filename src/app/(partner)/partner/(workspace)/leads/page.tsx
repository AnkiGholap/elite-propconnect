import type { Metadata } from "next";
import Link from "next/link";
import { Button, buttonClass } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/status";
import { LeadStatusBadge, PageHeader, TextLink } from "@/components/partner/ui";
import { LEAD_STATUSES, LEAD_STATUS_LABEL, type LeadStatusValue } from "@/features/crm/status";
import { one } from "@/features/partners/page-utils";
import { formatDateIST } from "@/lib/format";
import { cn } from "@/lib/utils";
import { requirePartner } from "@/server/auth/session";
import { listPartnerLeads } from "@/server/services/leads";

export const metadata: Metadata = { title: "My leads" };

export default async function LeadsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const rawStatus = one(sp.status);
  const status = LEAD_STATUSES.find((s) => s === rawStatus);
  const q = one(sp.q)?.slice(0, 80) ?? "";
  const cursor = one(sp.cursor);
  const actor = await requirePartner();
  const { items, nextCursor } = await listPartnerLeads(actor, { status, q, cursor, limit: 25 });
  const href = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ status, q: q || undefined, ...extra })) if (v) p.set(k, v);
    const s = p.toString();
    return `/partner/leads${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="My leads"
        intro="Prospects you registered. Only you and the sales team can see them."
        action={
          <div className="flex flex-wrap gap-2">
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- file download, not a page */}
            <a href="/api/partner/leads/export" className={buttonClass({ variant: "outline" })}>Export CSV</a>
            <Link href="/partner/leads/new" className={buttonClass()}>Register a lead</Link>
          </div>
        }
      />
      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {[undefined, ...LEAD_STATUSES].map((s) => (
          <Link
            key={s ?? "all"}
            href={href({ status: s, cursor: undefined })}
            aria-current={s === status ? "true" : undefined}
            className={cn("inline-flex min-h-11 items-center border px-3 text-sm", s === status ? "border-burgundy bg-burgundy text-white" : "border-border-strong hover:bg-surface-2")}
          >
            {s ? LEAD_STATUS_LABEL[s as LeadStatusValue] : "All"}
          </Link>
        ))}
      </nav>
      <form role="search" className="mb-6 flex max-w-xl items-end gap-3">
        {status && <input type="hidden" name="status" value={status} />}
        <Field name="q" label="Search by name, phone or email" defaultValue={q} className="flex-1" />
        <Button type="submit" variant="outline">Search</Button>
      </form>

      {items.length === 0 ? (
        <EmptyState
          title={q || status ? "No leads match" : "No leads yet"}
          body={q || status ? "Clear the filters to see all your leads." : "Register a prospect to start tracking them through the pipeline."}
          action={q || status ? <Link href="/partner/leads" className={buttonClass({ variant: "outline" })}>Clear filters</Link> : <Link href="/partner/leads/new" className={buttonClass()}>Register a lead</Link>}
        />
      ) : (
        <>
          <div className="overflow-x-auto border border-border bg-surface">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <caption className="sr-only">Your leads</caption>
              <thead>
                <tr className="border-b border-border-strong text-xs uppercase tracking-wider text-muted">
                  <th scope="col" className="p-3 font-medium">Lead</th>
                  <th scope="col" className="p-3 font-medium">Status</th>
                  <th scope="col" className="p-3 font-medium">Score</th>
                  <th scope="col" className="p-3 font-medium">Registered</th>
                  <th scope="col" className="p-3 font-medium">Ownership until</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((l) => (
                  <tr key={l.id}>
                    <th scope="row" className="p-3 font-medium">
                      <TextLink href={`/partner/leads/${l.id}`}>{l.name}</TextLink>
                      <span className="block text-xs font-normal text-muted">{l.phone ?? l.email}</span>
                    </th>
                    <td className="p-3"><LeadStatusBadge status={l.status} /></td>
                    <td className="p-3 tabular-nums">{l.score}</td>
                    <td className="p-3">{formatDateIST(l.createdAt)}</td>
                    <td className="p-3">{l.ownershipExpiresAt ? formatDateIST(l.ownershipExpiresAt) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {nextCursor && <div className="mt-4"><Link href={href({ cursor: nextCursor })} className={buttonClass({ variant: "outline" })}>Load more</Link></div>}
        </>
      )}
    </>
  );
}
