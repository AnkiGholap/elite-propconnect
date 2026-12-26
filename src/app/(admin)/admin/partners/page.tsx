import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, TableShell, Td, Th } from "@/components/admin/page";
import { Badge, EmptyState, ErrorState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { requirePermission } from "@/server/auth/session";
import { listPartners } from "@/server/services/partners";
import { PARTNER_STATUS_LABEL } from "@/features/partners/schema";
import { inputClass } from "@/components/admin/crm/shared-utils";
import { formatDateIST } from "@/lib/format";

export const metadata: Metadata = { title: "Partners" };

type SP = Promise<{ q?: string; status?: string; cursor?: string }>;
const STATUSES = ["PENDING_REVIEW", "CHANGES_REQUESTED", "APPROVED", "REJECTED", "SUSPENDED", "DRAFT"] as const;
const TONE = { DRAFT: "neutral", PENDING_REVIEW: "warning", CHANGES_REQUESTED: "info", APPROVED: "success", REJECTED: "danger", SUSPENDED: "danger" } as const;

export default async function PartnersPage({ searchParams }: { searchParams: SP }) {
  const actor = await requirePermission("partner:read", "/admin/partners");
  const sp = await searchParams;
  const data = await listPartners(actor, { status: sp.status, q: sp.q, cursor: sp.cursor }).catch(() => null);
  const nextHref = (cursor: string) => {
    const u = new URLSearchParams();
    if (sp.q) u.set("q", sp.q);
    if (sp.status) u.set("status", sp.status);
    u.set("cursor", cursor);
    return `/admin/partners?${u}`;
  };

  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Partners" }]} title="Partners" description="Channel partner applications and accounts." />
      <form method="get" role="search" className="mb-4 flex flex-wrap items-end gap-3">
        <label className="space-y-1.5 text-sm font-medium"><span>Search</span><input name="q" defaultValue={sp.q ?? ""} placeholder="Company, contact or referral code" className={`${inputClass} w-72 max-w-full`} /></label>
        <label className="space-y-1.5 text-sm font-medium">
          <span>Status</span>
          <select name="status" defaultValue={sp.status ?? ""} className={inputClass}>
            <option value="">All</option>
            {STATUSES.map((s) => <option key={s} value={s}>{PARTNER_STATUS_LABEL[s]}</option>)}
          </select>
        </label>
        <button type="submit" className={buttonClass({ variant: "outline" })}>Filter</button>
      </form>

      {data === null ? (
        <ErrorState message="Partners could not be loaded. Check the filters and try again." />
      ) : data.items.length === 0 ? (
        <EmptyState title="No partners found" body={sp.q || sp.status ? "Try clearing the filters." : "Applications appear here once partners register."} />
      ) : (
        <>
          <TableShell caption="Partners">
            <thead><tr><Th>Company</Th><Th>Contact</Th><Th>City</Th><Th>Status</Th><Th>Updated</Th></tr></thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p.id} className="hover:bg-surface-2/60">
                  <Td><Link href={`/admin/partners/${p.id}`} className="font-medium underline-offset-2 hover:underline">{p.companyName}</Link><p className="text-xs text-muted">{p.referralCode}</p></Td>
                  <Td>{p.contactName}</Td>
                  <Td>{p.city ?? "—"}</Td>
                  <Td><Badge tone={TONE[p.status]}>{PARTNER_STATUS_LABEL[p.status]}</Badge></Td>
                  <Td className="whitespace-nowrap">{formatDateIST(p.updatedAt)}</Td>
                </tr>
              ))}
            </tbody>
          </TableShell>
          {data.nextCursor && (
            <div className="mt-4 flex justify-end"><Link href={nextHref(data.nextCursor)} rel="next" className={buttonClass({ variant: "outline", size: "sm" })}>Next page</Link></div>
          )}
        </>
      )}
    </>
  );
}
