import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, TableShell, Td, Th } from "@/components/admin/page";
import { SeoSubnav } from "@/components/seo/subnav";
import { Badge, EmptyState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import type { SeoEntityKind } from "@/features/seo/schema";
import { cn } from "@/lib/utils";
import { requirePermission } from "@/server/auth/session";
import { listSeoEntities } from "@/server/services/seo";

export const metadata: Metadata = { title: "Page SEO" };
export const dynamic = "force-dynamic";

const KINDS: { value: SeoEntityKind | ""; label: string }[] = [
  { value: "", label: "All" },
  { value: "post", label: "Posts" },
  { value: "page", label: "Pages" },
  { value: "locality", label: "Locality guides" },
];
const KIND_LABEL: Record<SeoEntityKind, string> = { post: "Post", page: "Page", locality: "Locality guide" };

export default async function SeoEntitiesPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const actor = await requirePermission("seo:manage", "/admin/seo/entities");
  const { kind } = await searchParams;
  const filter = KINDS.find((k) => k.value && k.value === kind)?.value || undefined;
  const items = await listSeoEntities(actor, filter as SeoEntityKind | undefined);

  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "SEO", href: "/admin/seo" }, { label: "Page SEO" }]} title="Page SEO" description="Title, description, canonical and social fields for each content entry, with a manual approval step." />
      <SeoSubnav current="/admin/seo/entities" />
      <nav aria-label="Filter by type" className="mb-4 flex flex-wrap gap-2">
        {KINDS.map((k) => (
          <Link
            key={k.label}
            href={k.value ? `/admin/seo/entities?kind=${k.value}` : "/admin/seo/entities"}
            aria-current={(filter ?? "") === k.value ? "page" : undefined}
            className={cn(buttonClass({ variant: (filter ?? "") === k.value ? "primary" : "outline", size: "sm" }))}
          >
            {k.label}
          </Link>
        ))}
      </nav>
      {items.length === 0 ? (
        <EmptyState title="No content entries yet" body="Posts, pages and locality guides appear here once they are created in the content manager." />
      ) : (
        <TableShell caption="Content entries and their SEO state">
          <thead><tr><Th>Entry</Th><Th>Type</Th><Th>Status</Th><Th>Checks</Th><Th>SEO approval</Th></tr></thead>
          <tbody>
            {items.map((e) => {
              const fails = e.checklist.filter((c) => c.status === "fail").length;
              const warns = e.checklist.filter((c) => c.status === "warn").length;
              return (
                <tr key={`${e.kind}:${e.id}`} className="hover:bg-surface-2/60">
                  <Td>
                    <Link href={`/admin/seo/entities/${e.kind}/${e.id}`} className="font-medium underline-offset-2 hover:underline">{e.title}</Link>
                    <span className="block break-all font-mono text-xs text-muted">{e.path}</span>
                  </Td>
                  <Td>{KIND_LABEL[e.kind]}</Td>
                  <Td><Badge tone={e.status === "PUBLISHED" ? "success" : e.status === "IN_REVIEW" ? "warning" : "neutral"}>{e.status.replace("_", " ").toLowerCase()}</Badge></Td>
                  <Td>{fails > 0 ? <Badge tone="danger">{fails} to fix</Badge> : warns > 0 ? <Badge tone="warning">{warns} to review</Badge> : <Badge tone="success">All pass</Badge>}</Td>
                  <Td>{e.seo.approved ? <Badge tone="success">Approved</Badge> : <Badge>Not approved</Badge>}</Td>
                </tr>
              );
            })}
          </tbody>
        </TableShell>
      )}
    </>
  );
}
