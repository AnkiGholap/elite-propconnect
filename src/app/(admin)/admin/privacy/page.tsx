import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { getRetentionSettings, listPrivacyRequests } from "@/server/services/privacy";
import { PageHeader, Pagination, Panel, TableShell, Td, Th } from "@/components/admin/page";
import { Badge, EmptyState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { RetentionForm } from "@/components/privacy/retention-form";
import { REQUEST_STATES, REQUEST_TYPES, REQUEST_TYPE_LABEL, type RequestState, type RequestType } from "@/features/privacy/schema";
import { formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Privacy requests" };
export const dynamic = "force-dynamic";

type SP = Promise<{ state?: string; type?: string; page?: string }>;
const TONE = { OPEN: "warning", DONE: "success", REJECTED: "neutral" } as const;

export default async function PrivacyConsolePage({ searchParams }: { searchParams: SP }) {
  const actor = await requirePermission("lead:write", "/admin/privacy");
  const sp = await searchParams;
  const state = (REQUEST_STATES as readonly string[]).includes(sp.state ?? "") ? (sp.state as RequestState) : undefined;
  const type = (REQUEST_TYPES as readonly string[]).includes(sp.type ?? "") ? (sp.type as RequestType) : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const [data, retention] = await Promise.all([
    listPrivacyRequests(actor, { state, type, page }),
    can(actor, "settings:manage") ? getRetentionSettings(actor) : Promise.resolve(null),
  ]);
  const href = (p: number) => {
    const u = new URLSearchParams();
    if (state) u.set("state", state);
    if (type) u.set("type", type);
    u.set("page", String(p));
    return `/admin/privacy?${u}`;
  };
  const select = "block min-h-11 rounded-[var(--radius)] border border-border-strong bg-surface px-3 text-[15px] font-normal";

  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Privacy" }]} title="Privacy requests" description="Access, deletion and opt-out requests submitted through the public form." />
      <form method="get" role="search" className="mb-4 flex flex-wrap items-end gap-3">
        <label className="space-y-1.5 text-sm font-medium">
          <span>Status</span>
          <select name="state" defaultValue={state ?? ""} className={select}>
            <option value="">All</option>
            {REQUEST_STATES.map((s) => <option key={s} value={s}>{s === "OPEN" ? "Open" : s === "DONE" ? "Completed" : "Rejected"}</option>)}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          <span>Type</span>
          <select name="type" defaultValue={type ?? ""} className={select}>
            <option value="">All</option>
            {REQUEST_TYPES.map((t) => <option key={t} value={t}>{REQUEST_TYPE_LABEL[t]}</option>)}
          </select>
        </label>
        <button type="submit" className={buttonClass({ variant: "outline" })}>Filter</button>
      </form>

      {data.items.length === 0 ? (
        <EmptyState title="No requests" body={state || type ? "Try clearing the filters." : "No one has submitted a privacy request yet."} />
      ) : (
        <TableShell caption="Privacy requests">
          <thead>
            <tr><Th>Received</Th><Th>Type</Th><Th>Contact</Th><Th>Status</Th></tr>
          </thead>
          <tbody>
            {data.items.map((r) => (
              <tr key={r.id} className="hover:bg-surface-2/60">
                <Td>{formatDateTimeIST(r.createdAt)}</Td>
                <Td><Link href={`/admin/privacy/${r.id}`} className="font-medium underline-offset-2 hover:underline">{REQUEST_TYPE_LABEL[r.type]}</Link></Td>
                <Td className="break-all">{r.contact}</Td>
                <Td><Badge tone={TONE[r.state]}>{r.state === "OPEN" ? "Open" : r.state === "DONE" ? "Completed" : "Rejected"}</Badge></Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
      <Pagination page={data.page} pageCount={data.pageCount} total={data.total} hrefFor={href} />

      <Panel title="Retention" className="mt-8">
        {retention ? <RetentionForm initialDays={retention.retentionDays} /> : <p className="text-sm text-muted">Changing the retention period needs the settings permission.</p>}
      </Panel>
    </>
  );
}
