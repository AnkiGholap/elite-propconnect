import type { Metadata } from "next";
import { Badge, EmptyState } from "@/components/ui/status";
import { PageHeader, TextLink } from "@/components/partner/ui";
import { PROJECT_STATUS_LABEL } from "@/components/builder/ui";
import { orNotFound } from "@/features/builder-portal/page-utils";
import { requireBuilder } from "@/server/auth/session";
import { listBuilderProjects } from "@/server/services/builder-portal";

export const metadata: Metadata = { title: "Projects" };
export const dynamic = "force-dynamic";

export default async function BuilderProjectsPage() {
  const actor = await requireBuilder();
  const projects = await orNotFound(listBuilderProjects(actor));
  return (
    <>
      <PageHeader title="Projects" intro="Your listed projects. You can propose updates; our team reviews them before anything changes." />
      {projects.length === 0 ? (
        <EmptyState title="No projects yet" body="Projects linked to your organisation will appear here." />
      ) : (
        <div className="overflow-x-auto border border-border bg-surface">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">Your projects</caption>
            <thead>
              <tr className="border-b border-border-strong text-xs uppercase tracking-wider text-muted">
                <th scope="col" className="p-3 font-medium">Project</th>
                <th scope="col" className="p-3 font-medium">Location</th>
                <th scope="col" className="p-3 font-medium">Status</th>
                <th scope="col" className="p-3 font-medium">Units</th>
                <th scope="col" className="p-3 font-medium">Requests in review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {projects.map((p) => (
                <tr key={p.id}>
                  <th scope="row" className="p-3 font-medium"><TextLink href={`/builder/projects/${p.id}`}>{p.name}</TextLink></th>
                  <td className="p-3">{[p.locality, p.city].filter(Boolean).join(", ") || "—"}</td>
                  <td className="p-3"><Badge tone={p.live ? "success" : "neutral"}>{p.live ? "Live" : (PROJECT_STATUS_LABEL[p.status] ?? p.status)}</Badge></td>
                  <td className="p-3 tabular-nums">{p.units}</td>
                  <td className="p-3 tabular-nums">{p.pendingRequests || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
