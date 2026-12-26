import type { Metadata } from "next";
import { requirePermission } from "@/server/auth/session";
import { listRuleProjects, listRules } from "@/server/services/commissions";
import { can } from "@/server/permissions";
import { PageHeader, Panel } from "@/components/admin/page";
import { CreateRuleForm, RuleActions } from "@/components/finance/rule-forms";
import { Badge, EmptyState, Notice } from "@/components/ui/status";
import { TAX_COPY } from "@/features/bookings/labels";
import { bpsToPercent } from "@/features/commissions/calc";
import { TRIGGER_LABEL, type Trigger } from "@/features/commissions/schema";
import { formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Commission rules" };
export const dynamic = "force-dynamic";

export default async function RulesPage() {
  const actor = await requirePermission("finance:read", "/admin/finance/rules");
  const canWrite = can(actor, "commission:rule:write");
  const [rules, projects] = await Promise.all([listRules(actor), canWrite ? listRuleProjects(actor) : Promise.resolve([])]);

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Finance", href: "/admin/finance" }, { label: "Rules" }]}
        title="Commission rules"
        description="Rates per project. Rules start disabled; each version needs approval from someone other than its author before the rule can be enabled."
      />
      <div className="mb-6"><Notice tone="warning">{TAX_COPY}</Notice></div>
      <div className="space-y-5">
        {rules.length === 0 ? (
          <EmptyState title="No commission rules yet" body="Without an enabled, approved rule no commission claims are drafted when bookings are confirmed." />
        ) : (
          rules.map((r) => {
            const pending = r.versions.filter((v) => !v.approvedById);
            return (
              <Panel key={r.id} title={r.name} actions={<Badge tone={r.enabled ? "success" : "neutral"}>{r.enabled ? "Enabled" : "Disabled"}</Badge>}>
                <p className="mb-4 text-sm text-muted">{r.projectName} · created {formatDateTimeIST(r.createdAt)}</p>
                <ul className="mb-4 divide-y divide-border border border-border text-sm">
                  {r.versions.map((v) => (
                    <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                      <span>
                        <span className="font-medium">Version {v.number}</span> · {bpsToPercent(v.rateBps)} · {TRIGGER_LABEL[v.trigger as Trigger] ?? v.trigger}
                        {v.milestones && <span className="block text-xs text-muted">{v.milestones.map((m) => `${m.name} ${bpsToPercent(m.shareBps)}`).join(", ")}</span>}
                        <span className="block text-xs text-muted">Effective {formatDateTimeIST(v.effectiveFrom)}</span>
                      </span>
                      <Badge tone={v.approvedById ? "success" : "warning"}>{v.approvedById ? "Approved" : "Awaiting approval"}</Badge>
                    </li>
                  ))}
                </ul>
                {canWrite && (
                  <RuleActions
                    ruleId={r.id}
                    enabled={r.enabled}
                    hasApproved={r.versions.some((v) => !!v.approvedById)}
                    pendingVersions={pending.map((v) => ({ id: v.id, number: v.number, mine: v.createdById === actor.userId }))}
                  />
                )}
              </Panel>
            );
          })
        )}
        {canWrite ? (
          <Panel title="Create a rule">
            <CreateRuleForm projects={projects} />
          </Panel>
        ) : (
          <Notice tone="info">You can review rules but not change them.</Notice>
        )}
      </div>
    </>
  );
}
