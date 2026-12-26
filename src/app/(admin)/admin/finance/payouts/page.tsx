import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/auth/session";
import { listPayouts } from "@/server/services/commissions";
import { PageHeader, Pagination, TableShell, Td, Th } from "@/components/admin/page";
import { EmptyState, Notice } from "@/components/ui/status";
import { exactInr } from "@/components/bookings/status";
import { PAYOUT_COPY } from "@/features/bookings/labels";
import { one } from "@/features/partners/page-utils";
import { formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Payout records" };
export const dynamic = "force-dynamic";

export default async function PayoutsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const actor = await requirePermission("finance:read", "/admin/finance/payouts");
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const data = await listPayouts(actor, { page });
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Finance", href: "/admin/finance" }, { label: "Payout records" }]} title="Payout records" description="Reconciliation entries for commission paid outside the platform." />
      <div className="mb-4"><Notice tone="info">{PAYOUT_COPY} To add one, open an invoiced claim and choose Record payout.</Notice></div>
      {data.items.length === 0 ? (
        <EmptyState title="No payouts recorded" body="Payout records appear once finance reconciles a payment against an invoiced claim." />
      ) : (
        <TableShell caption="Payout records">
          <thead>
            <tr><Th>Recorded</Th><Th>Partner</Th><Th>Booking</Th><Th>Amount</Th><Th>Reference</Th><Th>Paid on</Th></tr>
          </thead>
          <tbody>
            {data.items.map((p) => (
              <tr key={p.id}>
                <Td>{formatDateTimeIST(p.createdAt)}</Td>
                <Td><Link href={`/admin/finance/claims/${p.claimId}`} className="underline-offset-2 hover:underline">{p.partnerName}</Link></Td>
                <Td>{p.bookingReference}</Td>
                <Td className="tabular-nums">{exactInr(p.amountPaise)}</Td>
                <Td>{p.reference ?? "—"}</Td>
                <Td>{p.paidAt ? formatDateTimeIST(p.paidAt) : "—"}</Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
      <Pagination page={data.page} pageCount={data.pageCount} total={data.total} hrefFor={(p) => `/admin/finance/payouts?page=${p}`} />
    </>
  );
}
