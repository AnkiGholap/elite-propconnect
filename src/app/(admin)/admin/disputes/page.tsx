import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, TableShell, Td, Th } from "@/components/admin/page";
import { Badge, EmptyState, ErrorState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { requirePermission } from "@/server/auth/session";
import { listDisputesAdmin } from "@/server/services/crm-admin";
import { ResolveDispute } from "@/components/admin/crm/dispute-resolve";
import { inputClass } from "@/components/admin/crm/shared-utils";
import { formatDateIST } from "@/lib/format";

export const metadata: Metadata = { title: "Ownership disputes" };

type SP = Promise<{ status?: string }>;
const LABEL = { OPEN: "Open", RESOLVED_KEEP: "Kept owner", RESOLVED_TRANSFER: "Transferred", REJECTED: "Rejected" } as const;
const TONE = { OPEN: "warning", RESOLVED_KEEP: "neutral", RESOLVED_TRANSFER: "info", REJECTED: "neutral" } as const;

export default async function DisputesPage({ searchParams }: { searchParams: SP }) {
  const actor = await requirePermission("lead:dispute", "/admin/disputes");
  const { status } = await searchParams;
  const rows = await listDisputesAdmin(actor, status).catch(() => null);

  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Disputes" }]} title="Ownership disputes" description="Partners who believe a lead they tried to register belongs to them. Decide who keeps it." />
      <form method="get" className="mb-4 flex flex-wrap items-end gap-3">
        <label className="space-y-1.5 text-sm font-medium">
          <span>Status</span>
          <select name="status" defaultValue={status ?? ""} className={inputClass}>
            <option value="">All</option>
            {Object.entries(LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <button type="submit" className={buttonClass({ variant: "outline" })}>Filter</button>
      </form>
      {rows === null ? (
        <ErrorState message="Disputes could not be loaded. Try a different filter." />
      ) : rows.length === 0 ? (
        <EmptyState title="No disputes" body={status ? "No dispute has this status." : "Nothing to review right now."} />
      ) : (
        <TableShell caption="Ownership disputes">
          <thead><tr><Th>Lead</Th><Th>Raised by</Th><Th>Current owner</Th><Th>Raised</Th><Th>Status</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.id}>
                <Td>
                  <Link href={`/admin/leads/${d.lead.id}`} className="font-medium underline-offset-2 hover:underline">{d.lead.name}</Link>
                  {d.note && <p className="mt-1 max-w-xs text-xs text-muted">“{d.note}”</p>}
                  {d.resolution && <p className="mt-1 max-w-xs text-xs text-muted">Resolution: {d.resolution}</p>}
                </Td>
                <Td>{d.raisedBy}</Td>
                <Td>{d.currentOwner ?? "—"}</Td>
                <Td className="whitespace-nowrap">{formatDateIST(d.createdAt)}</Td>
                <Td><Badge tone={TONE[d.status]}>{LABEL[d.status]}</Badge></Td>
                <Td>{d.status === "OPEN" ? <ResolveDispute disputeId={d.id} leadName={d.lead.name} /> : null}</Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
    </>
  );
}
