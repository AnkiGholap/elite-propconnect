import type { Metadata } from "next";
import Link from "next/link";
import { Badge, EmptyState, Notice } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { PageHeader } from "@/components/partner/ui";
import { UnitRequestForm } from "@/components/builder/forms";
import { UNIT_STATUS_LABEL, UNIT_STATUS_TONE } from "@/components/builder/ui";
import { one, orNotFound } from "@/features/builder-portal/page-utils";
import { formatDateIST, formatPaise } from "@/lib/format";
import { requireBuilder } from "@/server/auth/session";
import { listBuilderProjects, listBuilderUnits } from "@/server/services/builder-portal";

export const metadata: Metadata = { title: "Inventory" };
export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function BuilderInventoryPage({ searchParams }: { searchParams: SP }) {
  const actor = await requireBuilder();
  const sp = await searchParams;
  const projects = await orNotFound(listBuilderProjects(actor));
  if (projects.length === 0) return (<><PageHeader title="Inventory" /><EmptyState title="No projects yet" body="Inventory appears once a project is linked to your organisation." /></>);

  const projectId = projects.find((p) => p.id === one(sp.project))?.id ?? projects[0]!.id;
  const status = one(sp.status);
  const q = one(sp.q);
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const data = await orNotFound(listBuilderUnits(actor, projectId, { status, q, page }));
  const href = (p: number) => {
    const u = new URLSearchParams({ project: projectId, page: String(p) });
    if (status) u.set("status", status);
    if (q) u.set("q", q);
    return `/builder/inventory?${u}`;
  };

  return (
    <>
      <PageHeader title="Inventory" intro="Units are read-only here. To change availability or price, send a request and our team will review it." />
      <form method="get" role="search" className="mb-5 flex flex-wrap items-end gap-3">
        <label className="space-y-1.5 text-sm font-medium">
          <span>Project</span>
          <select name="project" defaultValue={projectId} className="block min-h-11 min-w-56 border border-border-strong bg-surface px-3 text-[15px]">
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          <span>Availability</span>
          <select name="status" defaultValue={status ?? ""} className="block min-h-11 border border-border-strong bg-surface px-3 text-[15px]">
            <option value="">All</option>
            {Object.entries(UNIT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          <span>Unit code</span>
          <input name="q" defaultValue={q ?? ""} maxLength={40} className="block min-h-11 w-40 border border-border-strong bg-surface px-3 text-[15px]" />
        </label>
        <button type="submit" className={buttonClass({ variant: "outline" })}>Apply</button>
      </form>

      <p className="mb-3 text-sm text-muted">{data.projectName} · {data.total} unit{data.total === 1 ? "" : "s"}</p>
      {data.items.length === 0 ? (
        <EmptyState title="No units found" body={status || q ? "No unit matches these filters." : "No units have been added to this project yet."} />
      ) : (
        <div className="overflow-x-auto border border-border bg-surface">
          <table className="w-full min-w-[46rem] text-left text-sm">
            <caption className="sr-only">Units of {data.projectName}</caption>
            <thead>
              <tr className="border-b border-border-strong text-xs uppercase tracking-wider text-muted">
                <th scope="col" className="p-3 font-medium">Unit</th>
                <th scope="col" className="p-3 font-medium">Tower and floor</th>
                <th scope="col" className="p-3 font-medium">Configuration</th>
                <th scope="col" className="p-3 font-medium">Price</th>
                <th scope="col" className="p-3 font-medium">Availability</th>
                <th scope="col" className="p-3 font-medium">Change</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.items.map((u) => (
                <tr key={u.id} className="align-top">
                  <th scope="row" className="p-3 font-medium">{u.code}</th>
                  <td className="p-3">{[u.tower, u.floor !== null ? `Floor ${u.floor}` : null].filter(Boolean).join(", ") || "—"}</td>
                  <td className="p-3">{u.configuration ?? "—"}</td>
                  <td className="p-3 tabular-nums">{formatPaise(u.pricePaise)}</td>
                  <td className="p-3"><Badge tone={UNIT_STATUS_TONE[u.status]}>{UNIT_STATUS_LABEL[u.status]}</Badge><span className="mt-1 block text-xs text-muted">Since {formatDateIST(u.statusUpdatedAt)}</span></td>
                  <td className="p-3">
                    {u.hasPendingRequest ? <Badge tone="warning">Request in review</Badge> : <UnitRequestForm projectId={projectId} unit={{ id: u.id, code: u.code, status: u.status, pricePaise: u.pricePaise }} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.pageCount > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-between text-sm">
          {page > 1 ? <Link href={href(page - 1)} className={buttonClass({ variant: "outline", size: "sm" })}>Previous</Link> : <span />}
          <span className="text-muted">Page {page} of {data.pageCount}</span>
          {page < data.pageCount ? <Link href={href(page + 1)} className={buttonClass({ variant: "outline", size: "sm" })}>Next</Link> : <span />}
        </nav>
      )}
      <div className="mt-6"><Notice tone="info">A unit that was changed after you sent a request may need to be requested again.</Notice></div>
    </>
  );
}
