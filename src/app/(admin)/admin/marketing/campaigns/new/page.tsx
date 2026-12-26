import type { Metadata } from "next";
import { requirePermission } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listPublishedProjects } from "@/server/services/marketing-content";
import { PageHeader } from "@/components/admin/page";
import { EmptyState } from "@/components/ui/status";
import { CampaignWizard } from "@/components/marketing/campaign-wizard";
import { siteOrigin } from "@/server/services/marketing-shared";

export const metadata: Metadata = { title: "New campaign" };

export default async function NewCampaignPage() {
  const actor = await requirePermission("marketing:read", "/admin/marketing/campaigns/new");
  const projects = await listPublishedProjects(actor);
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Marketing", href: "/admin/marketing" }, { label: "Campaigns", href: "/admin/marketing/campaigns" }, { label: "New" }]} title="New campaign" />
      {projects.length === 0 ? (
        <EmptyState title="No published projects" body="Only published projects can be advertised." />
      ) : (
        <CampaignWizard projects={projects} siteOrigin={siteOrigin()} canDraft={can(actor, "marketing:draft")} />
      )}
    </>
  );
}
