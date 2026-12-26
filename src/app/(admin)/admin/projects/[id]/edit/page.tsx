import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/session";
import { getProject } from "@/server/services/projects";
import { HttpError } from "@/server/security/api";
import { PageHeader, StageBadge } from "@/components/admin/page";
import { ProjectWizard } from "@/components/admin/project-wizard";
import { EmptyState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";

export const metadata: Metadata = { title: "Edit project" };

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("project:write", `/admin/projects/${id}/edit`);
  const project = await getProject(actor, id).catch((e) => {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  });
  const crumbs = [{ label: "Admin", href: "/admin" }, { label: "Projects", href: "/admin/projects" }, { label: project.draft.name, href: `/admin/projects/${id}` }, { label: "Edit" }];

  return (
    <>
      <PageHeader crumbs={crumbs} title={project.draft.name} description="Project details" actions={<StageBadge stage={project.stage} live={project.isLive} />} />
      {project.actions.save.allowed ? (
        <ProjectWizard projectId={id} initialDraft={project.draft} initialUpdatedAt={project.updatedAt} builderName={project.builder.name} slug={project.slug} />
      ) : (
        <EmptyState
          title="This project cannot be edited right now"
          body={project.actions.save.reason}
          action={<Link href={`/admin/projects/${id}`} className={buttonClass()}>Back to project</Link>}
        />
      )}
    </>
  );
}
