import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listBuilders } from "@/server/services/builders";
import { PageHeader, Pagination, TableShell, Td, Th } from "@/components/admin/page";
import { Badge, EmptyState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";

export const metadata: Metadata = { title: "Builders" };

type SP = Promise<{ q?: string; active?: string; page?: string }>;

export default async function BuildersPage({ searchParams }: { searchParams: SP }) {
  const actor = await requirePermission("builder:read", "/admin/builders");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const active = sp.active === "true" ? true : sp.active === "false" ? false : undefined;
  const data = await listBuilders(actor, { q: sp.q, active, page });
  const href = (p: number) => {
    const u = new URLSearchParams();
    if (sp.q) u.set("q", sp.q);
    if (sp.active) u.set("active", sp.active);
    u.set("page", String(p));
    return `/admin/builders?${u}`;
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Builders" }]}
        title="Builders"
        description="Developers whose projects are listed on the platform."
        actions={can(actor, "builder:write") ? <Link href="/admin/builders/new" className={buttonClass()}>New builder</Link> : undefined}
      />
      <form method="get" role="search" className="mb-4 flex flex-wrap items-end gap-3">
        <label className="space-y-1.5 text-sm font-medium">
          <span>Search</span>
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Builder name" className="block min-h-11 w-64 max-w-full rounded-[var(--radius)] border border-border-strong bg-surface px-3 text-[15px] font-normal" />
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          <span>Status</span>
          <select name="active" defaultValue={sp.active ?? ""} className="block min-h-11 rounded-[var(--radius)] border border-border-strong bg-surface px-3 text-[15px] font-normal">
            <option value="">All</option>
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </select>
        </label>
        <button type="submit" className={buttonClass({ variant: "outline" })}>Filter</button>
      </form>

      {data.items.length === 0 ? (
        <EmptyState title="No builders found" body={sp.q || sp.active ? "Try clearing the filters." : "Add the first builder to start creating projects."} />
      ) : (
        <TableShell caption="Builders">
          <thead>
            <tr><Th>Name</Th><Th>RERA</Th><Th>Projects</Th><Th>Authorization</Th><Th>Status</Th></tr>
          </thead>
          <tbody>
            {data.items.map((b) => (
              <tr key={b.id} className="hover:bg-surface-2/60">
                <Td><Link href={`/admin/builders/${b.id}`} className="font-medium underline-offset-2 hover:underline">{b.name}</Link></Td>
                <Td>{b.reraNumber ?? "—"}</Td>
                <Td className="tabular-nums">{b.projects}</Td>
                <Td>{b.hasEvidence ? <Badge tone="success">On file</Badge> : <Badge tone="warning">Missing</Badge>}</Td>
                <Td>{b.active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}</Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
      <Pagination page={data.page} pageCount={data.pageCount} total={data.total} hrefFor={href} />
    </>
  );
}
