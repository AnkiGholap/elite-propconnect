import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/auth/session";
import { listBookingsStaff } from "@/server/services/bookings";
import { PageHeader, Pagination, TableShell, Td, Th } from "@/components/admin/page";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, Notice } from "@/components/ui/status";
import { BookingBadge, exactInr } from "@/components/bookings/status";
import { BOOKING_LABEL, BOOKING_NO_PAYMENT_COPY } from "@/features/bookings/labels";
import { one } from "@/features/partners/page-utils";
import { formatDateTimeIST } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Bookings" };
export const dynamic = "force-dynamic";

const STATUSES = ["HELD", "BUILDER_CONFIRMED", "CANCELLED", "EXPIRED", "REJECTED"] as const;

export default async function BookingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const actor = await requirePermission("booking:manage", "/admin/bookings");
  const status = STATUSES.find((s) => s === one(sp.status));
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const data = await listBookingsStaff(actor, { status, page });
  const href = (p: number) => `/admin/bookings?${new URLSearchParams({ ...(status ? { status } : {}), page: String(p) })}`;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Bookings" }]}
        title="Bookings"
        description="Unit holds and builder confirmations."
        actions={<Link href="/admin/bookings/new" className={buttonClass()}>Request a hold</Link>}
      />
      <div className="mb-4"><Notice tone="info">{BOOKING_NO_PAYMENT_COPY}</Notice></div>
      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {[undefined, ...STATUSES].map((s) => (
          <Link key={s ?? "all"} href={s ? `/admin/bookings?status=${s}` : "/admin/bookings"} aria-current={s === status ? "true" : undefined} className={cn("inline-flex min-h-11 items-center gap-2 border px-3 text-sm", s === status ? "border-burgundy bg-burgundy text-white" : "border-border-strong hover:bg-surface-2")}>
            {s ? BOOKING_LABEL[s] : "All"}
            {s && <span className="tabular-nums opacity-80">{data.counts[s] ?? 0}</span>}
          </Link>
        ))}
      </nav>
      {data.items.length === 0 ? (
        <EmptyState title={status ? "No bookings with this status" : "No bookings yet"} body="Holds requested by partners or staff appear here for builder confirmation." />
      ) : (
        <TableShell caption="Bookings">
          <thead>
            <tr><Th>Reference</Th><Th>Lead</Th><Th>Project and unit</Th><Th>Agreed price</Th><Th>Status</Th><Th>Hold expires</Th></tr>
          </thead>
          <tbody>
            {data.items.map((b) => (
              <tr key={b.id} className="hover:bg-surface-2/60">
                <Td><Link href={`/admin/bookings/${b.id}`} className="font-medium underline-offset-2 hover:underline">{b.reference}</Link></Td>
                <Td>{b.leadName}{b.partnerName && <span className="block text-xs text-muted">{b.partnerName}</span>}</Td>
                <Td>{b.projectName}<span className="block text-xs text-muted">{b.unit ? `Unit ${b.unit.code}` : "No unit"}</span></Td>
                <Td className="tabular-nums">{exactInr(b.agreedPricePaise)}</Td>
                <Td><BookingBadge status={b.status} /></Td>
                <Td>{b.status === "HELD" && b.holdExpiresAt ? formatDateTimeIST(b.holdExpiresAt) : "—"}</Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
      <Pagination page={data.page} pageCount={data.pageCount} total={data.total} hrefFor={href} />
    </>
  );
}
