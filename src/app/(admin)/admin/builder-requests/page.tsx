import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge, EmptyState, ErrorState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { PageHeader, Pagination, TableShell, Td, Th } from "@/components/admin/page";
import { inputClass } from "@/components/admin/crm/shared-utils";
import { KIND_LABEL, REQUEST_STATUSES, STATUS_LABEL, type RequestKind } from "@/features/builder-portal/schema";
import { formatDateTimeIST } from "@/lib/format";
import { getActor } from "@/server/auth/session";
import { ForbiddenError } from "@/server/permissions";
import { listBuilderRequestsAdmin } from "@/server/services/builder-portal";

export const metadata: Metadata = { title: "Builder requests" };
export const dynamic = "force-dynamic";

const TONE = { PENDING: "warning", APPROVED: "success", REJECTED: "danger" } as const;
type SP = Promise<{ status?: string; kind?: string; builderId?: string; page?: string }>;

export default async function BuilderRequestsAdminPage({ searchParams }: { searchParams: SP }) {
  const actor = await getActor();
  if (!actor) redirect("/login?next=/admin/builder-requests");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  let data: Awaited<ReturnType<typeof listBuilderRequestsAdmin>> | null = null;
  try {
    data = await listBuilderRequestsAdmin(actor, { status: sp.status, kind: sp.kind, builderId: sp.builderId, page });
  } catch (e) {
    if (e instanceof ForbiddenError) redirect("/forbidden");
  }
  const href = (p: number) => {
    const u = new URLSearchParams();
    for (const k of ["status", "kind", "builderId"] as const) if (sp[k]) u.set(k, sp[k]!);
    u.set("page", String(p));
    return `/admin/builder-requests?${u}`;
  };

  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Builder requests" }]} title="Builder requests" description="Changes proposed by builders. Approving applies the change through the normal project, inventory or finance workflow." />
      {data === null ? (
        <ErrorState message="Requests could not be loaded. Try again." />
      ) : (
        <>
          <form method="get" className="mb-4 flex flex-wrap items-end gap-3">
            <label className="space-y-1.5 text-sm font-medium">
              <span>Status</span>
              <select name="status" defaultValue={sp.status ?? ""} className={inputClass}>
                <option value="">All</option>
                {REQUEST_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              <span>Type</span>
              <select name="kind" defaultValue={sp.kind ?? ""} className={inputClass}>
                <option value="">All types</option>
                {data.kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              <span>Builder</span>
              <select name="builderId" defaultValue={sp.builderId ?? ""} className={inputClass}>
                <option value="">All builders</option>
                {data.builders.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            <button type="submit" className={buttonClass({ variant: "outline" })}>Filter</button>
          </form>
          {data.items.length === 0 ? (
            <EmptyState title="No requests" body={sp.status || sp.kind || sp.builderId ? "No request matches these filters." : "Builders have not sent any requests yet."} />
          ) : (
            <>
              <TableShell caption="Builder requests">
                <thead><tr><Th>Request</Th><Th>Builder</Th><Th>Project</Th><Th>Sent</Th><Th>Status</Th></tr></thead>
                <tbody>
                  {data.items.map((r) => (
                    <tr key={r.id}>
                      <Td>
                        <Link href={`/admin/builder-requests/${r.id}`} className="font-medium underline-offset-2 hover:underline">{KIND_LABEL[r.kind as RequestKind]}</Link>
                        <p className="max-w-xs text-xs text-muted">{r.summary}</p>
                      </Td>
                      <Td>{r.builderName}<span className="block text-xs text-muted">{r.requestedBy}</span></Td>
                      <Td>{r.projectName}</Td>
                      <Td className="whitespace-nowrap">{formatDateTimeIST(r.createdAt)}</Td>
                      <Td><Badge tone={TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge></Td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
              <Pagination page={data.page} pageCount={data.pageCount} total={data.total} hrefFor={href} />
            </>
          )}
        </>
      )}
    </>
  );
}
