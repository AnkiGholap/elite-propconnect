import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/server/db";
import { requirePermission } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listProviders } from "@/server/services/marketing-connections";
import { refreshStalePosts } from "@/server/services/marketing-posts";
import { PageHeader, Panel } from "@/components/admin/page";
import { IntegrationBadge } from "@/components/marketing/ui";
import { formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Marketing studio" };

const LINKS = [
  { href: "/admin/marketing/content", title: "Create content", body: "Generate copy from a published project and compose the image." },
  { href: "/admin/marketing/calendar", title: "Publishing calendar", body: "Schedule, review and reschedule posts in IST." },
  { href: "/admin/marketing/campaigns", title: "Paid campaigns", body: "Build Meta and Google drafts. Activation is a separate approved step." },
  { href: "/admin/marketing/reports", title: "Reports", body: "Provider-reported results next to CRM attribution." },
  { href: "/admin/marketing/connections", title: "Connections", body: "Provider status, permissions and webhooks." },
];

export default async function MarketingHub() {
  const actor = await requirePermission("marketing:read", "/admin/marketing");
  await refreshStalePosts().catch(() => undefined);
  const [providers, posts, campaigns, failedEvents] = await Promise.all([
    listProviders(actor),
    db.socialPost.groupBy({ by: ["status"], _count: true }),
    db.campaign.groupBy({ by: ["status"], _count: true }),
    db.providerWebhookEvent.count({ where: { processedAt: null, error: { not: null } } }),
  ]);
  const p = (s: string) => posts.find((x) => x.status === s)?._count ?? 0;
  const c = (s: string) => campaigns.find((x) => x.status === s)?._count ?? 0;
  const stats = [
    { label: "Posts awaiting review", value: p("IN_REVIEW"), href: "/admin/marketing/calendar" },
    { label: "Stale posts", value: p("STALE"), href: "/admin/marketing/calendar", warn: p("STALE") > 0 },
    { label: "Failed posts", value: p("FAILED"), href: "/admin/marketing/calendar", warn: p("FAILED") > 0 },
    { label: "Campaigns awaiting approval", value: c("IN_REVIEW"), href: "/admin/marketing/campaigns" },
    { label: "Active campaigns", value: c("ACTIVE"), href: "/admin/marketing/campaigns" },
    { label: "Failed webhook events", value: failedEvents, href: "/admin/marketing/connections", warn: failedEvents > 0 },
  ];
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Marketing" }]} title="Marketing studio" description="Content, publishing and paid campaigns built from approved, published project facts." />
      <section aria-label="Provider status" className="mb-6 grid gap-3 sm:grid-cols-3">
        {providers.map((pr) => (
          <Link key={pr.provider} href="/admin/marketing/connections" className="block border border-border bg-surface p-4 hover:bg-surface-2">
            <p className="text-sm text-muted">{pr.label}</p>
            <div className="mt-2 flex items-center gap-2"><IntegrationBadge status={pr.status} /></div>
            <p className="mt-2 text-xs text-muted">{pr.lastCheckedAt ? `Checked ${formatDateTimeIST(pr.lastCheckedAt)} IST` : "Not checked yet"}</p>
          </Link>
        ))}
      </section>
      <section aria-label="Work queue" className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-6">
        {stats.map((s) => (
          <Link key={s.label} href={s.href} className="block border border-border bg-surface p-4 hover:bg-surface-2">
            <p className={`font-display text-4xl tabular-nums ${s.warn ? "text-danger" : ""}`}>{s.value}</p>
            <p className="mt-1 text-xs text-muted">{s.label}</p>
          </Link>
        ))}
      </section>
      <Panel title="Workspace">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {LINKS.map((l) => (
            <li key={l.href} className="border-t border-border-strong pt-3">
              <Link href={l.href} className="font-display text-2xl underline-offset-4 hover:underline">{l.title}</Link>
              <p className="mt-1 text-sm text-muted">{l.body}</p>
            </li>
          ))}
        </ul>
        {!can(actor, "marketing:draft") && <p className="mt-4 text-sm text-muted">Your role is read-only here. Drafting needs marketing:draft.</p>}
      </Panel>
    </>
  );
}
