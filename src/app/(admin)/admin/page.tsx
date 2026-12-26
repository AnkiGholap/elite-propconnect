import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getActor } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listBuilders } from "@/server/services/builders";
import { inventoryTotals } from "@/server/services/inventory";
import { listProjects, stageCounts } from "@/server/services/projects";
import { Panel, PageHeader, StageBadge, STAGE_LABEL } from "@/components/admin/page";
import { roleLabel } from "@/components/admin/roles";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/status";
import { formatDateTimeIST } from "@/lib/format";
import { STAGES } from "@/features/projects/workflow";

export const metadata: Metadata = { title: "Dashboard" };

function Stat({ label, value, href }: { label: string; value: number | string; href?: string }) {
  const body = (
    <>
      <p className="text-xs uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-1 font-display text-4xl tabular-nums">{value}</p>
    </>
  );
  const cls = "block border border-border bg-surface p-4";
  return href ? <Link href={href} className={`${cls} hover:border-border-strong`}>{body}</Link> : <div className={cls}>{body}</div>;
}

export default async function AdminHome() {
  const actor = await getActor();
  if (!actor) redirect("/login?next=/admin");
  const canProjects = can(actor, "project:read");
  const canReview = can(actor, "project:review");
  const [counts, awaiting, mine, inv, builders] = await Promise.all([
    canProjects ? stageCounts(actor) : null,
    canProjects && canReview ? listProjects(actor, { status: "IN_REVIEW", pageSize: 6 }) : null,
    canProjects && !canReview && can(actor, "project:write") ? listProjects(actor, { status: "DRAFT", pageSize: 6 }) : null,
    can(actor, "inventory:read") ? inventoryTotals(actor) : null,
    can(actor, "builder:read") ? listBuilders(actor, { active: true, pageSize: 1 }) : null,
  ]);
  const queue = awaiting ?? mine;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin" }, { label: "Dashboard" }]}
        title="Dashboard"
        description={`Signed in as ${roleLabel(actor.roles)}.`}
        actions={can(actor, "project:write") ? <Link href="/admin/projects/new" className={buttonClass()}>New project</Link> : undefined}
      />

      {counts && (
      <section aria-label="Projects by stage" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {STAGES.map((s) => (
          <Stat key={s} label={STAGE_LABEL[s]} value={counts[s] ?? 0} href={`/admin/projects?status=${s}`} />
        ))}
      </section>
      )}

      {!canProjects && !inv && !builders && <EmptyState title="Welcome" body="Your workspace sections appear in the navigation as they become available to your role." />}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        {queue && (
          <Panel title={canReview ? "Awaiting review" : "Your drafts"}>
            {queue.items.length === 0 ? (
              <EmptyState title="Nothing waiting" body={canReview ? "Projects submitted for review will appear here." : "Drafts you start will appear here."} />
            ) : (
              <ul className="divide-y divide-border">
                {queue.items.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div className="min-w-0">
                      <Link href={`/admin/projects/${p.id}`} className="font-medium underline-offset-2 hover:underline">{p.name}</Link>
                      <p className="text-sm text-muted">{p.builder.name} · updated {formatDateTimeIST(p.updatedAt)}</p>
                    </div>
                    <StageBadge stage={p.status} live={p.isLive} revision={p.revision} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}

        <div className="space-y-6">
          {inv && (
            <Panel title="Inventory" actions={<Link href="/admin/inventory" className="text-sm underline underline-offset-2">Open</Link>}>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {Object.entries(inv.counts).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-muted">{k.charAt(0) + k.slice(1).toLowerCase()}</dt>
                    <dd className="text-2xl tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
            </Panel>
          )}
          {builders && (
            <Panel title="Builders" actions={<Link href="/admin/builders" className="text-sm underline underline-offset-2">Open</Link>}>
              <p className="text-sm text-muted"><span className="font-display text-3xl text-text tabular-nums">{builders.total}</span> active builder{builders.total === 1 ? "" : "s"}</p>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
