import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listInventory } from "@/server/services/inventory";
import { HttpError } from "@/server/security/api";
import { PageHeader, Pagination } from "@/components/admin/page";
import { InventoryManager } from "@/components/admin/inventory-manager";
import { buttonClass } from "@/components/ui/button";
import { UNIT_STATUSES } from "@/features/inventory/csv";

export const metadata: Metadata = { title: "Project inventory" };

type SP = Promise<{ q?: string; status?: string; towerId?: string; page?: string }>;
const field = "block min-h-11 rounded-[var(--radius)] border border-border-strong bg-surface px-3 text-[15px] font-normal";

export default async function ProjectInventory({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: SP }) {
  const { projectId } = await params;
  const sp = await searchParams;
  const actor = await requirePermission("inventory:read", `/admin/inventory/${projectId}`);
  const status = z.enum(UNIT_STATUSES).safeParse(sp.status);
  const page = Math.max(1, Number(sp.page) || 1);
  const data = await listInventory(actor, projectId, { q: sp.q, status: status.success ? status.data : undefined, towerId: sp.towerId || undefined, page }).catch((e) => {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  });
  const href = (p: number) => {
    const u = new URLSearchParams();
    for (const k of ["q", "status", "towerId"] as const) if (sp[k]) u.set(k, sp[k]!);
    u.set("page", String(p));
    return `?${u}`;
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Inventory", href: "/admin/inventory" }, { label: data.project.name }]}
        title={data.project.name}
        description={data.project.archived ? "This project is archived; inventory is read-only." : "Unit availability, pricing and structure."}
      />
      <dl className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Object.entries(data.counts).map(([k, v]) => (
          <div key={k} className="border border-border bg-surface p-3">
            <dt className="text-xs uppercase tracking-wider text-muted">{k.charAt(0) + k.slice(1).toLowerCase()}</dt>
            <dd className="font-display text-3xl tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      <form method="get" role="search" className="mb-4 flex flex-wrap items-end gap-3">
        <label className="space-y-1.5 text-sm font-medium"><span>Unit code</span><input name="q" defaultValue={sp.q ?? ""} className={`${field} w-44`} /></label>
        <label className="space-y-1.5 text-sm font-medium">
          <span>Status</span>
          <select name="status" defaultValue={status.success ? status.data : ""} className={field}>
            <option value="">All</option>
            {UNIT_STATUSES.map((s) => <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>)}
          </select>
        </label>
        {data.towers.length > 0 && (
          <label className="space-y-1.5 text-sm font-medium">
            <span>Tower</span>
            <select name="towerId" defaultValue={sp.towerId ?? ""} className={field}>
              <option value="">All</option>
              {data.towers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
        )}
        <button type="submit" className={buttonClass({ variant: "outline" })}>Filter</button>
      </form>

      <InventoryManager
        projectId={projectId}
        units={data.units}
        towers={data.towers}
        configurations={data.configurations}
        canWrite={can(actor, "inventory:write")}
        readOnly={data.project.archived}
      />
      <Pagination page={data.page} pageCount={data.pageCount} total={data.total} hrefFor={href} />
    </>
  );
}
