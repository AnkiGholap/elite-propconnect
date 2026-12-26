import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/status";
import { Badge } from "@/components/ui/status";
import { Card, PageHeader, TextLink } from "@/components/partner/ui";
import { LEAD_STATUSES, LEAD_STATUS_LABEL } from "@/features/crm/status";
import { getPartnerDashboard } from "@/features/partners/workspace";
import { formatDateIST, formatDateTimeIST } from "@/lib/format";
import { requirePartner } from "@/server/auth/session";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const actor = await requirePartner();
  const d = await getPartnerDashboard(actor);

  const nothingDue = d.overdue.length + d.upcoming.length + d.visits.length + d.newLeads.length + d.expiring.length === 0;

  return (
    <>
      <PageHeader
        eyebrow="Today"
        title="What needs you next"
        intro="Follow-ups, visits and new leads, in the order they need attention."
        action={<Link href="/partner/leads/new" className={buttonClass({ variant: "primary" })}>Register a lead</Link>}
      />

      {nothingDue ? (
        <EmptyState
          title={d.totalLeads === 0 ? "Register your first lead" : "Nothing needs attention"}
          body={d.totalLeads === 0 ? "Add a prospect with their consent and the projects they like. Their pipeline will appear here." : "No overdue follow-ups, upcoming visits or new leads right now."}
          action={d.totalLeads === 0 ? <Link href="/partner/leads/new" className={buttonClass()}>Register a lead</Link> : <Link href="/partner/tasks" className={buttonClass({ variant: "outline" })}>Plan a follow-up</Link>}
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {d.overdue.length > 0 && (
            <Card title="Overdue follow-ups" className="border-danger/40">
              <ul className="divide-y divide-border">
                {d.overdue.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                    <span>{t.leadId ? <TextLink href={`/partner/leads/${t.leadId}`}>{t.title}</TextLink> : t.title}</span>
                    <Badge tone="danger">{formatDateTimeIST(t.dueAt!)}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {d.visits.length > 0 && (
            <Card title="Site visits">
              <ul className="divide-y divide-border">
                {d.visits.map((v) => (
                  <li key={v.id} className="flex items-center justify-between gap-3 py-2.5">
                    <TextLink href={`/partner/leads/${v.leadId}`}>{v.lead.name}</TextLink>
                    <span className="text-sm text-muted">{v.scheduledAt ? formatDateTimeIST(v.scheduledAt) : "Time to be confirmed"}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {d.newLeads.length > 0 && (
            <Card title="New leads to contact" action={<TextLink href="/partner/leads?status=NEW">All new</TextLink>}>
              <ul className="divide-y divide-border">
                {d.newLeads.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3 py-2.5">
                    <TextLink href={`/partner/leads/${l.id}`}>{l.name}</TextLink>
                    <span className="text-sm text-muted">{formatDateIST(l.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {d.upcoming.length > 0 && (
            <Card title="Due this week" action={<TextLink href="/partner/tasks">All tasks</TextLink>}>
              <ul className="divide-y divide-border">
                {d.upcoming.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                    <span>{t.leadId ? <TextLink href={`/partner/leads/${t.leadId}`}>{t.title}</TextLink> : t.title}</span>
                    <span className="text-sm text-muted">{formatDateTimeIST(t.dueAt!)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {d.expiring.length > 0 && (
            <Card title="Ownership ending soon">
              <p className="mb-2 text-sm text-muted">After the date shown, another partner may register the same contact.</p>
              <ul className="divide-y divide-border">
                {d.expiring.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3 py-2.5">
                    <TextLink href={`/partner/leads/${l.id}`}>{l.name}</TextLink>
                    <Badge tone="warning">{formatDateIST(l.ownershipExpiresAt!)}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      <div className="mt-8 grid gap-5 lg:grid-cols-[2fr_1fr]">
        <Card title="Your pipeline" action={<TextLink href="/partner/leads">View leads</TextLink>}>
          {d.totalLeads === 0 ? (
            <p className="text-sm text-muted">No leads registered yet.</p>
          ) : (
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {LEAD_STATUSES.map((s) => (
                <div key={s}>
                  <dt className="text-xs uppercase tracking-wider text-muted">{LEAD_STATUS_LABEL[s]}</dt>
                  <dd className="font-sans text-3xl font-medium">
                    <Link href={`/partner/leads?status=${s}`} className="hover:underline">{d.statusCounts[s] ?? 0}</Link>
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </Card>
        <Card title="From the platform">
          {d.announcements.length === 0 ? (
            <p className="text-sm text-muted">No projects were published in the last 30 days.</p>
          ) : (
            <ul className="space-y-2.5">
              {d.announcements.map((a) => (
                <li key={a.projectId} className="text-sm">
                  <span className="block text-xs uppercase tracking-wider text-bronze">New project</span>
                  <TextLink href={`/partner/projects/${a.projectId}`}>{a.name}</TextLink>
                  <span className="text-muted"> · {a.city}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {(d.unread > 0 || d.openDisputes > 0) && (
        <p className="mt-6 text-sm text-muted">
          {d.unread > 0 && <><TextLink href="/partner/notifications">{d.unread} unread {d.unread === 1 ? "notification" : "notifications"}</TextLink>. </>}
          {d.openDisputes > 0 && <>{d.openDisputes} lead review {d.openDisputes === 1 ? "request is" : "requests are"} with the sales team.</>}
        </p>
      )}
    </>
  );
}
