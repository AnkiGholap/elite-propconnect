import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/auth/session";
import { cmsOverview } from "@/server/services/cms";
import { PageHeader, Panel } from "@/components/admin/page";
import { KIND_LABEL, KIND_SEGMENT, type CmsKind } from "@/features/cms/schema";

export const metadata: Metadata = { title: "Content" };

const linkCls = "mt-3 inline-flex min-h-11 items-center text-burgundy underline underline-offset-4";

export default async function CmsHome() {
  const actor = await requirePermission("cms:write", "/admin/cms");
  const o = await cmsOverview(actor);
  const rows: { kind: CmsKind; counts: Partial<Record<string, number>> }[] = [
    { kind: "post", counts: o.posts },
    { kind: "page", counts: o.pages },
    { kind: "locality", counts: o.localities },
  ];
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Content" }]} title="Content" description="Blog posts, pages, locality guides, FAQs and site-wide content. Publishing needs a second reviewer." />
      <div className="grid gap-4 sm:grid-cols-2">
        {rows.map((r) => (
          <Panel key={r.kind} title={KIND_LABEL[r.kind].plural}>
            <p className="text-sm text-muted">
              {r.counts.PUBLISHED ?? 0} published · {r.counts.IN_REVIEW ?? 0} in review · {r.counts.DRAFT ?? 0} drafts · {r.counts.ARCHIVED ?? 0} archived
            </p>
            <Link href={`/admin/cms/${KIND_SEGMENT[r.kind]}`} className={linkCls}>Manage {KIND_LABEL[r.kind].plural.toLowerCase()}</Link>
          </Panel>
        ))}
        <Panel title="FAQs">
          <p className="text-sm text-muted">{o.faqs.published} published · {o.faqs.hidden} hidden</p>
          <Link href="/admin/cms/faqs" className={linkCls}>Manage FAQs</Link>
        </Panel>
        <Panel title="Site content">
          <p className="text-sm text-muted">Homepage copy, banners, navigation links and testimonials: draft, preview and publish.</p>
          <Link href="/admin/cms/site" className={linkCls}>Open site content</Link>
        </Panel>
      </div>
    </>
  );
}
