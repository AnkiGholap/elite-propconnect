import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Pagination, TableShell, Td, Th } from "@/components/admin/page";
import { EmptyState, ErrorState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { requirePermission } from "@/server/auth/session";
import { listAudit, parseAuditFilters } from "@/server/services/audit-query";
import { inputClass } from "@/components/admin/crm/shared-utils";
import { formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Audit log" };

type SP = Promise<Record<string, string | string[] | undefined>>;
const dateInput = (d?: Date) => (d ? d.toISOString().slice(0, 10) : "");

export default async function AuditPage({ searchParams }: { searchParams: SP }) {
  const actor = await requirePermission("audit:read", "/admin/audit");
  const filters = parseAuditFilters(await searchParams);
  const data = await listAudit(actor, filters).catch(() => null);

  const base = new URLSearchParams();
  if (filters.action) base.set("action", filters.action);
  if (filters.resource) base.set("resource", filters.resource);
  if (filters.actorId) base.set("actorId", filters.actorId);
  if (filters.resourceId) base.set("resourceId", filters.resourceId);
  if (filters.from) base.set("from", dateInput(filters.from));
  if (filters.to) base.set("to", dateInput(filters.to));
  const hrefFor = (p: number) => `/admin/audit?${new URLSearchParams({ ...Object.fromEntries(base), page: String(p) })}`;

  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Audit log" }]} title="Audit log" description="Who did what, and when. Values that look like secrets are hidden." />
      <form method="get" role="search" aria-label="Filter audit log" className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1.5 text-sm font-medium"><span>Action starts with</span><input name="action" defaultValue={filters.action ?? ""} placeholder="lead.export" className={inputClass} /></label>
        <label className="space-y-1.5 text-sm font-medium">
          <span>Resource</span>
          <select name="resource" defaultValue={filters.resource ?? ""} className={inputClass}>
            <option value="">All</option>
            {(data?.resources ?? []).map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-medium"><span>Resource ID</span><input name="resourceId" defaultValue={filters.resourceId ?? ""} className={inputClass} /></label>
        <label className="space-y-1.5 text-sm font-medium"><span>Actor (user ID)</span><input name="actorId" defaultValue={filters.actorId ?? ""} className={inputClass} /></label>
        <label className="space-y-1.5 text-sm font-medium"><span>From</span><input type="date" name="from" defaultValue={dateInput(filters.from)} className={inputClass} /></label>
        <label className="space-y-1.5 text-sm font-medium"><span>To</span><input type="date" name="to" defaultValue={dateInput(filters.to)} className={inputClass} /></label>
        <div className="flex items-end gap-2 sm:col-span-2">
          <button type="submit" className={buttonClass()}>Apply filters</button>
          {base.size > 0 && <Link href="/admin/audit" className={buttonClass({ variant: "ghost" })}>Clear</Link>}
        </div>
      </form>

      {data === null ? (
        <ErrorState message="The audit log could not be loaded." />
      ) : data.items.length === 0 ? (
        <EmptyState title="No entries" body={base.size ? "No entry matches these filters." : "Nothing has been recorded yet."} />
      ) : (
        <>
          <TableShell caption="Audit entries">
            <thead><tr><Th>When</Th><Th>Actor</Th><Th>Action</Th><Th>Resource</Th><Th>Details</Th></tr></thead>
            <tbody>
              {data.items.map((e) => (
                <tr key={e.id} className="align-top">
                  <Td className="whitespace-nowrap text-xs">{formatDateTimeIST(e.at)}</Td>
                  <Td>{e.actorName}{e.ip && <p className="text-xs text-muted">{e.ip}</p>}</Td>
                  <Td><code className="text-xs">{e.action}</code></Td>
                  <Td>{e.resource}{e.resourceId && <p className="max-w-[12rem] truncate text-xs text-muted" title={e.resourceId}>{e.resourceId}</p>}</Td>
                  <Td>
                    {e.meta ? (
                      <details>
                        <summary className="cursor-pointer text-xs underline underline-offset-2">View</summary>
                        <pre className="mt-2 max-w-md overflow-x-auto whitespace-pre-wrap break-words bg-surface-2 p-2 text-xs">{JSON.stringify(e.meta, null, 2)}</pre>
                      </details>
                    ) : <span className="text-muted">—</span>}
                  </Td>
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
