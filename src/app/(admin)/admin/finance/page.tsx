import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/auth/session";
import { financeOverview, listClaimsStaff } from "@/server/services/commissions";
import { PageHeader, Pagination, TableShell, Td, Th } from "@/components/admin/page";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, Notice } from "@/components/ui/status";
import { ClaimBadge, exactInr } from "@/components/bookings/status";
import { CLAIM_LABEL, PAYOUT_COPY, TAX_COPY } from "@/features/bookings/labels";
import { one } from "@/features/partners/page-utils";
import { formatDateIST } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Finance" };
export const dynamic = "force-dynamic";

const STATUSES = ["DRAFT", "SUBMITTED", "APPROVED", "INVOICED", "PAID", "REJECTED", "REVERSED"] as const;

export default async function FinancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const actor = await requirePermission("finance:read", "/admin/finance");
  const status = STATUSES.find((s) => s === one(sp.status)) ?? "SUBMITTED";
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const [overview, claims] = await Promise.all([financeOverview(actor), listClaimsStaff(actor, { status, page })]);
  const href = (p: number) => `/admin/finance?${new URLSearchParams({ status, page: String(p) })}`;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Finance" }]}
        title="Finance"
        description="Commission claims, approvals and payout reconciliation."
        actions={
          <>
            <Link href="/admin/finance/rules" className={buttonClass({ variant: "outline" })}>Commission rules</Link>
            <Link href="/admin/finance/payouts" className={buttonClass({ variant: "outline" })}>Payout records</Link>
          </>
        }
      />
      <div className="mb-6 grid gap-3 md:grid-cols-2">
        <Notice tone="info">{PAYOUT_COPY}</Notice>
        <Notice tone="warning">{TAX_COPY}</Notice>
      </div>
      {overview.versionsAwaitingApproval > 0 && (
        <div className="mb-4">
          <Notice tone="warning">{overview.versionsAwaitingApproval} commission rule version{overview.versionsAwaitingApproval === 1 ? " is" : "s are"} awaiting approval. <Link href="/admin/finance/rules" className="underline">Review rules</Link></Notice>
        </div>
      )}
      <nav aria-label="Filter claims by status" className="mb-4 flex flex-wrap gap-2">
        {STATUSES.map((s) => (
          <Link key={s} href={`/admin/finance?status=${s}`} aria-current={s === status ? "true" : undefined} className={cn("inline-flex min-h-11 items-center gap-2 border px-3 text-sm", s === status ? "border-burgundy bg-burgundy text-white" : "border-border-strong hover:bg-surface-2")}>
            {CLAIM_LABEL[s]}
            <span className="tabular-nums opacity-80">{overview.counts[s] ?? 0}</span>
          </Link>
        ))}
      </nav>
      {claims.items.length === 0 ? (
        <EmptyState title={`No ${(CLAIM_LABEL[status] ?? status).toLowerCase()} claims`} body={status === "SUBMITTED" ? "Nothing is waiting for approval." : "Claims appear here as bookings are confirmed under an approved, enabled rule."} />
      ) : (
        <TableShell caption={`${CLAIM_LABEL[status] ?? status} commission claims`}>
          <thead>
            <tr><Th>Partner</Th><Th>Booking</Th><Th>Project</Th><Th>Net amount</Th><Th>Outstanding</Th><Th>Status</Th><Th>Created</Th></tr>
          </thead>
          <tbody>
            {claims.items.map((c) => (
              <tr key={c.id} className="hover:bg-surface-2/60">
                <Td><Link href={`/admin/finance/claims/${c.id}`} className="font-medium underline-offset-2 hover:underline">{c.partnerName}</Link></Td>
                <Td>{c.bookingReference}</Td>
                <Td>{c.projectName}</Td>
                <Td className="tabular-nums">{exactInr(c.netPaise)}</Td>
                <Td className="tabular-nums">{exactInr(c.outstandingPaise)}</Td>
                <Td><ClaimBadge status={c.status} /></Td>
                <Td>{formatDateIST(c.createdAt)}</Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
      <Pagination page={claims.page} pageCount={claims.pageCount} total={claims.total} hrefFor={href} />
    </>
  );
}
