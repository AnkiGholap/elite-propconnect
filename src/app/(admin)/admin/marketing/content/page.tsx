import type { Metadata } from "next";
import { requirePermission } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listPublishedProjects } from "@/server/services/marketing-content";
import { listProviders } from "@/server/services/marketing-connections";
import { PageHeader } from "@/components/admin/page";
import { EmptyState, Notice } from "@/components/ui/status";
import { ContentStudio } from "@/components/marketing/content-studio";

export const metadata: Metadata = { title: "Create marketing content" };

export default async function ContentPage() {
  const actor = await requirePermission("marketing:read", "/admin/marketing/content");
  const [projects, providers] = await Promise.all([listPublishedProjects(actor), listProviders(actor)]);
  const canDraft = can(actor, "marketing:draft");
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Marketing", href: "/admin/marketing" }, { label: "Create content" }]}
        title="Create content"
        description="Copy is built from the published version of a project: price, RERA and amenities are never typed in by hand."
      />
      {!canDraft && <div className="mb-4"><Notice tone="warning">Your role can view this page but cannot create content (marketing:draft is required).</Notice></div>}
      {projects.length === 0 ? (
        <EmptyState title="No published projects" body="Only projects that are published can be marketed. Publish a project first." />
      ) : (
        <ContentStudio projects={projects} providers={providers.map((p) => ({ provider: p.provider, status: p.status, reason: p.reason }))} canDraft={canDraft} />
      )}
    </>
  );
}
