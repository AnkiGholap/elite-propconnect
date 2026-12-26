import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Panel } from "@/components/admin/page";
import { Badge, Notice } from "@/components/ui/status";
import { SeoSubnav } from "@/components/seo/subnav";
import { buttonClass } from "@/components/ui/button";
import { formatDateTimeIST } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { getSeoOverview } from "@/server/services/seo";

export const metadata: Metadata = { title: "SEO control centre" };
export const dynamic = "force-dynamic";

const STATUS_TONE = { NOT_CONFIGURED: "neutral", TAG_ONLY: "info", CREDENTIALS_PRESENT: "warning" } as const;
const STATUS_LABEL = { NOT_CONFIGURED: "Not configured", TAG_ONLY: "Tag only, no data import", CREDENTIALS_PRESENT: "Credentials present, no sync" } as const;

export default async function SeoOverviewPage() {
  const actor = await requirePermission("seo:manage", "/admin/seo");
  const o = await getSeoOverview(actor);

  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "SEO" }]} title="SEO control centre" description="Technical health, page metadata, redirects and planning for the public site." />
      <SeoSubnav current="/admin/seo" />
      <Notice tone="info">Search rankings and indexing are decided by search engines and are never guaranteed. Nothing on this page reports or promises them.</Notice>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Site audit" actions={<Link href="/admin/seo/audit" className={buttonClass({ variant: "outline", size: "sm" })}>Open audit</Link>}>
          {o.audit ? (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <div><dt className="text-muted">Source</dt><dd>{o.audit.source}</dd></div>
              <div><dt className="text-muted">Last sync</dt><dd>{formatDateTimeIST(o.audit.finishedAt)}</dd></div>
              <div><dt className="text-muted">Date range</dt><dd>Point-in-time crawl (no date range)</dd></div>
              <div><dt className="text-muted">Pages checked</dt><dd className="tabular-nums">{o.audit.pagesChecked}</dd></div>
              <div><dt className="text-muted">Errors</dt><dd className="tabular-nums">{o.audit.summary.errors}</dd></div>
              <div><dt className="text-muted">Warnings</dt><dd className="tabular-nums">{o.audit.summary.warnings}</dd></div>
            </dl>
          ) : (
            <p className="text-muted">No audit has been run yet. Run one to check titles, headings, descriptions, images and links across published pages.</p>
          )}
        </Panel>

        <Panel title="Page SEO" actions={<Link href="/admin/seo/entities" className={buttonClass({ variant: "outline", size: "sm" })}>Review pages</Link>}>
          <dl className="grid grid-cols-3 gap-4 text-sm">
            <div><dt className="text-muted">Entries</dt><dd className="text-2xl tabular-nums">{o.entities.total}</dd></div>
            <div><dt className="text-muted">Published</dt><dd className="text-2xl tabular-nums">{o.entities.published}</dd></div>
            <div><dt className="text-muted">Awaiting approval</dt><dd className="text-2xl tabular-nums">{o.entities.unapprovedPublished}</dd></div>
          </dl>
        </Panel>

        <Panel title="Redirects" actions={<Link href="/admin/seo/redirects" className={buttonClass({ variant: "outline", size: "sm" })}>Manage</Link>}>
          <p className="text-sm">
            <span className="tabular-nums">{o.redirects.total}</span> manual {o.redirects.total === 1 ? "rule" : "rules"}.{" "}
            {o.redirects.issues > 0 ? <Badge tone="danger">{o.redirects.issues} to review</Badge> : <Badge tone="success">No conflicts</Badge>}
          </p>
        </Panel>

        <Panel title="Analytics and search data">
          <ul className="space-y-4">
            {o.integrations.map((i) => (
              <li key={i.id} className="text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{i.name}</p>
                  <Badge tone={STATUS_TONE[i.status]}>{STATUS_LABEL[i.status]}</Badge>
                </div>
                <p className="mt-1 text-muted">{i.detail}</p>
                <p className="mt-1 text-xs text-muted">Source: {i.source} · Date range: {i.dateRange ?? "none"} · Last sync: {i.lastSync ?? "never"}</p>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
