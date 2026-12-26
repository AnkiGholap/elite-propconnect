import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { requirePermission } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listBuilderOptions } from "@/server/services/builders";
import { listProjects } from "@/server/services/projects";
import { PageHeader, Pagination, STAGE_LABEL, StageBadge, TableShell, Td, Th } from "@/components/admin/page";
import { EmptyState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { STAGES } from "@/features/projects/workflow";
import { formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Projects" };

type SP = Promise<{ q?: string; status?: string; builderId?: string; page?: string }>;
const select = "block min-h-11 rounded-[var(--radius)] border border-border-strong bg-surface px-3 text-[15px] font-normal";

export default async function ProjectsPage({ searchParams }: { searchParams: SP }) {
  const actor = await requirePermission("project:read", "/admin/projects");
  const sp = await searchParams;
  const status = z.enum(STAGES).safeParse(sp.status);
  const page = Math.max(1, Number(sp.page) || 1);
  const [data, builders] = await Promise.all([
    listProjects(actor, { q: sp.q, status: status.success ? status.data : undefined, builderId: sp.builderId || undefined, page }),
    can(actor, "builder:read") ? listBuilderOptions(actor, false) : [],
  ]);
  const filtered = !!(sp.q || sp.status || sp.builderId);
  const href = (p: number) => {
    const u = new URLSearchParams();
    for (const k of ["q", "status", "builderId"] as const) if (sp[k]) u.set(k, sp[k]!);
    u.set("page", String(p));
    return `/admin/projects?${u}`;
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Projects" }]}
        title="Projects"
        description="Draft, review and publish project listings."
        actions={can(actor, "project:write") ? <Link href="/admin/projects/new" className={buttonClass()}>New project</Link> : undefined}
      />

      <form method="get" role="search" className="mb-4 flex flex-wrap items-end gap-3">
        <label className="space-y-1.5 text-sm font-medium">
          <span>Search</span>
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Project name" className={`${select} w-64 max-w-full`} />
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          <span>Status</span>
          <select name="status" defaultValue={status.success ? status.data : ""} className={select}>
            <option value="">All statuses</option>
            {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
          </select>
        </label>
        {builders.length > 0 && (
          <label className="space-y-1.5 text-sm font-medium">
            <span>Builder</span>
            <select name="builderId" defaultValue={sp.builderId ?? ""} className={select}>
              <option value="">All builders</option>
              {builders.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        )}
        <button type="submit" className={buttonClass({ variant: "outline" })}>Filter</button>
        {filtered && <Link href="/admin/projects" className={buttonClass({ variant: "ghost" })}>Clear</Link>}
      </form>

      {data.items.length === 0 ? (
        <EmptyState
          title={filtered ? "No matching projects" : "No projects yet"}
          body={filtered ? "Adjust or clear the filters." : "Create the first project draft to get started."}
          action={!filtered && can(actor, "project:write") ? <Link href="/admin/projects/new" className={buttonClass()}>New project</Link> : undefined}
        />
      ) : (
        <TableShell caption="Projects">
          <thead>
            <tr><Th>Project</Th><Th>Builder</Th><Th>Location</Th><Th>Status</Th><Th>Updated</Th></tr>
          </thead>
          <tbody>
            {data.items.map((p) => (
              <tr key={p.id} className="hover:bg-surface-2/60">
                <Td><Link href={`/admin/projects/${p.id}`} className="font-medium underline-offset-2 hover:underline">{p.name}</Link></Td>
                <Td>{p.builder.name}</Td>
                <Td>{[p.locality, p.city].filter(Boolean).join(", ") || "—"}</Td>
                <Td><StageBadge stage={p.status} live={p.isLive} revision={p.revision} /></Td>
                <Td className="whitespace-nowrap text-muted">{formatDateTimeIST(p.updatedAt)}</Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
      <Pagination page={data.page} pageCount={data.pageCount} total={data.total} hrefFor={href} />
    </>
  );
}
