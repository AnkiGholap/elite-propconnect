import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listCampaigns } from "@/server/services/marketing-campaigns";
import { PageHeader, TableShell, Td, Th } from "@/components/admin/page";
import { EmptyState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { StatusPill } from "@/components/marketing/ui";
import { rupees } from "@/components/marketing/format";

export const metadata: Metadata = { title: "Campaigns" };

export default async function CampaignsPage() {
  const actor = await requirePermission("marketing:read", "/admin/marketing/campaigns");
  const campaigns = await listCampaigns(actor);
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Marketing", href: "/admin/marketing" }, { label: "Campaigns" }]}
        title="Paid campaigns"
        description="Drafts are reviewed, approved and created paused on the provider. Activation is a separate step by a different person."
        actions={can(actor, "marketing:draft") ? <Link href="/admin/marketing/campaigns/new" className={buttonClass()}>New campaign</Link> : undefined}
      />
      {campaigns.length === 0 ? (
        <EmptyState title="No campaigns yet" body={can(actor, "marketing:draft") ? "Start a Meta or Google draft from a published project." : "Campaigns created by the marketing team will appear here."} />
      ) : (
        <TableShell caption="Campaigns">
          <thead>
            <tr><Th>Name</Th><Th>Platform</Th><Th>Status</Th><Th className="text-right">Daily budget</Th><Th className="text-right">Spend cap</Th><Th className="text-right">Reported spend</Th></tr>
          </thead>
          <tbody>
            {campaigns.map((c) => (
              <tr key={c.id} className="hover:bg-surface-2/60">
                <Td><Link href={`/admin/marketing/campaigns/${c.id}`} className="font-medium underline-offset-2 hover:underline">{c.name}</Link></Td>
                <Td>{c.platform === "META" ? "Meta" : "Google Ads"}</Td>
                <Td><StatusPill status={c.status} /></Td>
                <Td className="text-right tabular-nums">{rupees(c.dailyBudgetPaise)}</Td>
                <Td className="text-right tabular-nums">{rupees(c.spendCapPaise)}</Td>
                <Td className="text-right tabular-nums">{c.spentPaise ? rupees(c.spentPaise) : "Not synced"}</Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
    </>
  );
}
