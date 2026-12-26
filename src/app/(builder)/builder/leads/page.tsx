import type { Metadata } from "next";
import { EmptyState } from "@/components/ui/status";
import { PageHeader } from "@/components/partner/ui";
import { LeadStatusBadge } from "@/components/admin/crm/shared";
import { ScopeNotice } from "@/components/builder/ui";
import { orNotFound } from "@/features/builder-portal/page-utils";
import { formatDateIST } from "@/lib/format";
import { requireBuilder } from "@/server/auth/session";
import { listBuilderLeads } from "@/server/services/builder-portal";

export const metadata: Metadata = { title: "Referred leads" };
export const dynamic = "force-dynamic";

export default async function BuilderLeadsPage() {
  const actor = await requireBuilder();
  const leads = await orNotFound(listBuilderLeads(actor));
  return (
    <>
      <PageHeader title="Referred leads" intro="Buyers interested in your projects, with their current stage." />
      <div className="mb-5"><ScopeNotice /></div>
      {leads.length === 0 ? (
        <EmptyState title="No referred leads yet" body="Buyers who show interest in your projects will appear here." />
      ) : (
        <div className="overflow-x-auto border border-border bg-surface">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <caption className="sr-only">Referred leads</caption>
            <thead>
              <tr className="border-b border-border-strong text-xs uppercase tracking-wider text-muted">
                <th scope="col" className="p-3 font-medium">Buyer</th>
                <th scope="col" className="p-3 font-medium">Phone</th>
                <th scope="col" className="p-3 font-medium">Project</th>
                <th scope="col" className="p-3 font-medium">Stage</th>
                <th scope="col" className="p-3 font-medium">Referred</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {leads.map((l) => (
                <tr key={l.key}>
                  <th scope="row" className="p-3 font-medium">{l.firstName}</th>
                  <td className="p-3 tabular-nums">{l.phone}</td>
                  <td className="p-3">{l.projectName}</td>
                  <td className="p-3"><LeadStatusBadge status={l.stage} /></td>
                  <td className="p-3">{formatDateIST(l.referredAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
