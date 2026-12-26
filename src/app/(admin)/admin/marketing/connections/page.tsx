import type { Metadata } from "next";
import { requirePermission } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listProviders } from "@/server/services/marketing-connections";
import { db } from "@/server/db";
import { PageHeader } from "@/components/admin/page";
import { Notice } from "@/components/ui/status";
import { ConnectionsView } from "@/components/marketing/connections-view";

export const metadata: Metadata = { title: "Marketing connections" };

export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<{ connected?: string; error?: string }> }) {
  const actor = await requirePermission("marketing:read", "/admin/marketing/connections");
  const sp = await searchParams;
  const providers = await listProviders(actor);
  const accounts = await db.socialConnection.findMany({ select: { id: true, accountLabel: true, channel: true, status: true, tokenExpiresAt: true }, orderBy: { createdAt: "asc" } });
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Marketing", href: "/admin/marketing" }, { label: "Connections" }]}
        title="Connections"
        description="Each provider shows its real status. Nothing is published, sent or activated through a provider that is not connected."
      />
      <div className="mb-4 space-y-3" aria-live="polite">
        {sp.connected && <Notice tone="success">Meta authorisation completed.</Notice>}
        {sp.error && <Notice tone="danger">{sp.error}</Notice>}
      </div>
      <ConnectionsView
        providers={JSON.parse(JSON.stringify(providers))}
        accounts={accounts.map((a) => ({ id: a.id, label: a.accountLabel, channel: a.channel, status: a.status, expiresAt: a.tokenExpiresAt?.toISOString() ?? null }))}
        canConnect={can(actor, "marketing:connect")}
      />
    </>
  );
}
