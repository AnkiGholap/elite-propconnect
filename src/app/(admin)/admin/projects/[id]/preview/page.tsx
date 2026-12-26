import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/session";
import { getProject, getVersionSnapshot } from "@/server/services/projects";
import { HttpError } from "@/server/security/api";
import { PageHeader, Panel } from "@/components/admin/page";
import { SnapshotView } from "@/components/admin/snapshot-view";
import { AUDIENCES, previewFor, type Audience } from "@/features/projects/draft";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Preview" };
const NAMES: Record<Audience, string> = { PUBLIC: "Public", PARTNER: "Partner", ADMIN: "Admin" };

export default async function PreviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ audience?: string; version?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const actor = await requirePermission("project:read", `/admin/projects/${id}/preview`);
  const audience = AUDIENCES.find((a) => a === sp.audience) ?? "PUBLIC";
  const versionNo = Number(sp.version);
  const guard = (e: unknown): never => {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  };
  const project = await getProject(actor, id).catch(guard);
  const version = Number.isInteger(versionNo) && versionNo > 0 ? await getVersionSnapshot(actor, id, versionNo).catch(guard) : null;
  const content = version ? version.snapshot : project.draft;
  const qs = (a: Audience) => `?audience=${a}${version ? `&version=${version.number}` : ""}`;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Projects", href: "/admin/projects" }, { label: project.draft.name, href: `/admin/projects/${id}` }, { label: "Preview" }]}
        title="Preview"
        description={version ? `Version ${version.number} (${version.status.replace("_", " ").toLowerCase()})` : "Current working draft"}
      />
      <nav aria-label="Audience" className="mb-4 flex flex-wrap gap-1 border-b border-border">
        {AUDIENCES.map((a) => (
          <Link
            key={a}
            href={qs(a)}
            aria-current={a === audience ? "page" : undefined}
            className={cn("min-h-11 border-b-2 px-4 py-2.5 text-sm", a === audience ? "border-burgundy font-medium" : "border-transparent text-muted hover:text-text")}
          >
            {NAMES[a]} view
          </Link>
        ))}
        {version && <Link href={`?audience=${audience}`} className="ml-auto min-h-11 px-4 py-2.5 text-sm underline underline-offset-2">Back to current draft</Link>}
      </nav>
      <p className="mb-4 text-sm text-muted">
        {audience === "PUBLIC" && "What visitors see: partner terms, internal notes and non-public documents are removed."}
        {audience === "PARTNER" && "What approved channel partners see: partner terms and partner documents, without internal notes."}
        {audience === "ADMIN" && "Everything, including restricted content."}
      </p>
      <Panel>
        <SnapshotView data={previewFor(audience, content as Parameters<typeof previewFor>[1])} />
      </Panel>
    </>
  );
}
