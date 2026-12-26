import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/session";
import { auditTrail, getProject, listVersions } from "@/server/services/projects";
import { HttpError } from "@/server/security/api";
import { PageHeader, Panel, StageBadge, TableShell, Td, Th } from "@/components/admin/page";
import { WorkflowActions } from "@/components/admin/workflow-actions";
import { Notice } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Project" };

const ACTION_LABEL: Record<string, string> = {
  "project.create": "Created",
  "project.draft.save": "Draft saved",
  "project.submit": "Submitted for review",
  "project.request_changes": "Changes requested",
  "project.approve": "Approved",
  "project.publish": "Published",
  "project.archive": "Archived",
  "project.restore": "Restored to draft",
};

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("project:read", `/admin/projects/${id}`);
  const notFoundGuard = (e: unknown): never => {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  };
  const project = await getProject(actor, id).catch(notFoundGuard);
  const [versions, trail] = await Promise.all([listVersions(actor, id), auditTrail(actor, id, 15)]);
  const v = project.validation;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Projects", href: "/admin/projects" }, { label: project.draft.name }]}
        title={project.draft.name}
        description={`${project.builder.name}${project.slug ? ` · /${project.slug}` : ""}`}
        actions={
          <>
            <Link href={`/admin/projects/${id}/preview`} className={buttonClass({ variant: "outline" })}>Preview</Link>
            {project.actions.save.allowed && <Link href={`/admin/projects/${id}/edit`} className={buttonClass()}>Edit draft</Link>}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Panel title="Workflow">
            <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
              <StageBadge stage={project.stage} live={project.isLive} />
              {project.dirty && project.isLive && <span className="text-warning">Unpublished changes</span>}
              {project.publishedVersion && <span className="text-muted">Live version {project.publishedVersion}</span>}
              {project.publishedAt && <span className="text-muted">Published {formatDateTimeIST(project.publishedAt)}</span>}
            </div>
            <WorkflowActions projectId={id} actions={project.actions} stage={project.stage} />
          </Panel>

          <Panel title="Version history">
            {versions.length === 0 ? (
              <p className="text-sm text-muted">Versions are created when a draft is submitted, approved, published or archived.</p>
            ) : (
              <TableShell caption="Project versions">
                <thead>
                  <tr><Th>#</Th><Th>Status</Th><Th>By</Th><Th>When</Th><Th>Note</Th><Th><span className="sr-only">View</span></Th></tr>
                </thead>
                <tbody>
                  {versions.map((ver) => (
                    <tr key={ver.id}>
                      <Td className="tabular-nums">{ver.number}</Td>
                      <Td>{ver.status.replace("_", " ").toLowerCase()}{ver.isPublished && <span className="ml-2 text-success">live</span>}</Td>
                      <Td>{ver.createdBy}</Td>
                      <Td className="whitespace-nowrap text-muted">{formatDateTimeIST(ver.createdAt)}</Td>
                      <Td className="max-w-56 truncate">{ver.note ?? "—"}</Td>
                      <Td><Link className="underline underline-offset-2" href={`/admin/projects/${id}/preview?version=${ver.number}&audience=ADMIN`}>View</Link></Td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="Readiness">
            {v.valid && v.blockers.length === 0 ? (
              <Notice tone="success">All required content is complete. This project can be published once approved.</Notice>
            ) : (
              <div className="space-y-3 text-sm">
                {!v.valid && (
                  <div>
                    <p className="font-medium">Incomplete or invalid</p>
                    <ul className="mt-1 list-disc space-y-1 pl-5 text-danger">
                      {v.issues.slice(0, 12).map((i) => <li key={`${i.path}-${i.message}`}><span className="font-mono text-xs">{i.path || "project"}</span> — {i.message}</li>)}
                    </ul>
                    {v.issues.length > 12 && <p className="mt-1 text-muted">+{v.issues.length - 12} more</p>}
                  </div>
                )}
                {v.blockers.length > 0 && (
                  <div>
                    <p className="font-medium">Publish blockers</p>
                    <ul className="mt-1 list-disc space-y-1 pl-5 text-warning">{v.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
                  </div>
                )}
              </div>
            )}
          </Panel>

          <Panel title="Activity">
            {trail.length === 0 ? (
              <p className="text-sm text-muted">No activity yet.</p>
            ) : (
              <ol className="space-y-2 text-sm">
                {trail.map((t) => (
                  <li key={t.id} className="flex justify-between gap-3 border-b border-border pb-2">
                    <span>{ACTION_LABEL[t.action] ?? t.action}<span className="text-muted"> · {t.actor}</span></span>
                    <time dateTime={t.at} className="shrink-0 text-muted">{formatDateTimeIST(t.at)}</time>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
