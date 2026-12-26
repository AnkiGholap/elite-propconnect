import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/session";
import { listEntities } from "@/server/services/cms";
import { PageHeader, Pagination, TableShell, Td, Th } from "@/components/admin/page";
import { Badge, EmptyState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { formatDateTimeIST } from "@/lib/format";
import { KIND_LABEL, KIND_ROUTE } from "@/features/cms/schema";

export const metadata: Metadata = { title: "Content" };
const STATUSES = ["DRAFT", "IN_REVIEW", "PUBLISHED", "ARCHIVED"] as const;
const TONE = { DRAFT: "neutral", IN_REVIEW: "warning", PUBLISHED: "success", ARCHIVED: "danger" } as const;
const LABEL = { DRAFT: "Draft", IN_REVIEW: "In review", PUBLISHED: "Published", ARCHIVED: "Archived" } as const;

type Props = { params: Promise<{ kind: string }>; searchParams: Promise<{ q?: string; status?: string; page?: string }> };

export default async function CmsListPage({ params, searchParams }: Props) {
  const { kind: seg } = await params;
  const kind = KIND_ROUTE[seg];
  if (!kind) notFound();
  const actor = await requirePermission("cms:write", `/admin/cms/${seg}`);
  const sp = await searchParams;
  const status = (STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as (typeof STATUSES)[number]) : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const data = await listEntities(actor, kind, { q: sp.q, status, page });
  const href = (p: number) => {
    const u = new URLSearchParams();
    if (sp.q) u.set("q", sp.q);
    if (status) u.set("status", status);
    u.set("page", String(p));
    return `/admin/cms/${seg}?${u}`;
  };
  const label = KIND_LABEL[kind];
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Content", href: "/admin/cms" }, { label: label.plural }]}
        title={label.plural}
        actions={<Link href={`/admin/cms/${seg}/new`} className={buttonClass()}>New {label.singular.toLowerCase()}</Link>}
      />
      <form method="get" role="search" className="mb-4 flex flex-wrap items-end gap-3">
        <label className="space-y-1.5 text-sm font-medium">
          <span>Search</span>
          <input name="q" defaultValue={sp.q ?? ""} className="block min-h-11 w-64 max-w-full rounded-[var(--radius)] border border-border-strong bg-surface px-3 text-[15px] font-normal" />
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          <span>Status</span>
          <select name="status" defaultValue={status ?? ""} className="block min-h-11 rounded-[var(--radius)] border border-border-strong bg-surface px-3 text-[15px] font-normal">
            <option value="">All</option>
            {STATUSES.map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}
          </select>
        </label>
        <button type="submit" className={buttonClass({ variant: "outline" })}>Filter</button>
      </form>
      {data.items.length === 0 ? (
        <EmptyState title={`No ${label.plural.toLowerCase()} found`} body={sp.q || status ? "Try clearing the filters." : "Create the first draft to get started."} />
      ) : (
        <TableShell caption={label.plural}>
          <thead><tr><Th>Title</Th><Th>Address</Th><Th>Status</Th><Th>Updated</Th></tr></thead>
          <tbody>
            {data.items.map((i) => (
              <tr key={i.id} className="hover:bg-surface-2/60">
                <Td><Link href={`/admin/cms/${seg}/${i.id}`} className="font-medium underline-offset-2 hover:underline">{i.title}</Link></Td>
                <Td className="text-muted">{i.path}</Td>
                <Td>
                  <span className="inline-flex gap-1.5">
                    <Badge tone={TONE[i.status]}>{LABEL[i.status]}</Badge>
                    {i.hasPending && <Badge tone="info">Pending draft</Badge>}
                  </span>
                </Td>
                <Td className="whitespace-nowrap text-muted">{i.updatedAt.startsWith("1970") ? "-" : formatDateTimeIST(i.updatedAt)}</Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
      <Pagination page={data.page} pageCount={data.pageCount} total={data.total} hrefFor={href} />
    </>
  );
}
