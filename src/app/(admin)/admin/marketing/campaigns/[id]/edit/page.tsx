import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requirePermission } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { HttpError } from "@/server/security/api";
import { getCampaign } from "@/server/services/marketing-campaigns";
import { listPublishedProjects } from "@/server/services/marketing-content";
import { siteOrigin } from "@/server/services/marketing-shared";
import { PageHeader } from "@/components/admin/page";
import { CampaignWizard } from "@/components/marketing/campaign-wizard";

export const metadata: Metadata = { title: "Edit campaign" };

export default async function EditCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("marketing:read", `/admin/marketing/campaigns/${id}/edit`);
  const c = await getCampaign(actor, id).catch((e) => {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  });
  if (!c) notFound();
  if (!c.actions.canEdit) redirect(`/admin/marketing/campaigns/${id}`);
  const projects = await listPublishedProjects(actor);
  const destination = (() => {
    const u = new URL(c.landingUrl);
    for (const k of [...u.searchParams.keys()]) if (k.startsWith("utm_")) u.searchParams.delete(k);
    return u.toString();
  })();
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Marketing", href: "/admin/marketing" }, { label: "Campaigns", href: "/admin/marketing/campaigns" }, { label: c.name, href: `/admin/marketing/campaigns/${id}` }, { label: "Edit" }]} title="Edit campaign" />
      <CampaignWizard
        projects={projects}
        siteOrigin={siteOrigin()}
        canDraft={can(actor, "marketing:draft")}
        initial={{
          id: c.id,
          platform: c.platform,
          name: c.name,
          objective: c.objective,
          projectId: c.projectId ?? "",
          destinationUrl: destination,
          dailyBudgetPaise: c.dailyBudgetPaise,
          spendCapPaise: c.spendCapPaise,
          startsAt: c.startsAt,
          endsAt: c.endsAt,
          locations: c.targeting.locations,
          keywords: c.targeting.keywords,
          ads: c.ads,
        }}
      />
    </>
  );
}
