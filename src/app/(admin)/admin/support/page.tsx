import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Pagination, TableShell, Td, Th } from "@/components/admin/page";
import { Badge, EmptyState, ErrorState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { requirePermission } from "@/server/auth/session";
import { listTicketsStaff } from "@/server/services/crm-admin";
import { inputClass } from "@/components/admin/crm/shared-utils";
import { formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Support" };

type SP = Promise<{ q?: string; status?: string; page?: string }>;
const LABEL = { OPEN: "Open", IN_PROGRESS: "In progress", RESOLVED: "Resolved", CLOSED: "Closed" } as const;
const TONE = { OPEN: "warning", IN_PROGRESS: "info", RESOLVED: "success", CLOSED: "neutral" } as const;

export default async function SupportPage({ searchParams }: { searchParams: SP }) {
  const actor = await requirePermission("support:manage", "/admin/support");
  const sp = await searchParams;
  const data = await listTicketsStaff(actor, { status: sp.status, q: sp.q, page: Number(sp.page) || 1 }).catch(() => null);
  const hrefFor = (p: number) => {
    const u = new URLSearchParams();
    if (sp.q) u.set("q", sp.q);
    if (sp.status) u.set("status", sp.status);
    u.set("page", String(p));
    return `/admin/support?${u}`;
  };

  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Support" }]} title="Support tickets" description="Questions and issues raised by partners." />
      <form method="get" role="search" className="mb-4 flex flex-wrap items-end gap-3">
        <label className="space-y-1.5 text-sm font-medium"><span>Search subject</span><input name="q" defaultValue={sp.q ?? ""} className={`${inputClass} w-64 max-w-full`} /></label>
        <label className="space-y-1.5 text-sm font-medium">
          <span>Status</span>
          <select name="status" defaultValue={sp.status ?? ""} className={inputClass}>
            <option value="">All</option>
            {Object.entries(LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <button type="submit" className={buttonClass({ variant: "outline" })}>Filter</button>
      </form>
      {data === null ? (
        <ErrorState message="Tickets could not be loaded." />
      ) : data.items.length === 0 ? (
        <EmptyState title="No tickets" body={sp.q || sp.status ? "Try clearing the filters." : "Nothing has been raised yet."} />
      ) : (
        <>
          <TableShell caption="Support tickets">
            <thead><tr><Th>Subject</Th><Th>From</Th><Th>Status</Th><Th>Assignee</Th><Th className="text-right">Replies</Th><Th>Updated</Th></tr></thead>
            <tbody>
              {data.items.map((t) => (
                <tr key={t.id} className="hover:bg-surface-2/60">
                  <Td><Link href={`/admin/support/${t.id}`} className="font-medium underline-offset-2 hover:underline">{t.subject}</Link></Td>
                  <Td>{t.from}</Td>
                  <Td><Badge tone={TONE[t.status]}>{LABEL[t.status]}</Badge></Td>
                  <Td>{t.assignee ?? <span className="text-muted">Unassigned</span>}</Td>
                  <Td className="text-right tabular-nums">{t.replies}</Td>
                  <Td className="whitespace-nowrap">{formatDateTimeIST(t.updatedAt)}</Td>
                </tr>
              ))}
            </tbody>
          </TableShell>
          <Pagination page={data.page} pageCount={data.pageCount} total={data.total} hrefFor={hrefFor} />
        </>
      )}
    </>
  );
}
