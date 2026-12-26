import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, Panel } from "@/components/admin/page";
import { Badge } from "@/components/ui/status";
import { can } from "@/server/permissions";
import { getLeadAdmin, leadFilterOptions, listExecutives } from "@/server/services/crm-admin";
import { requireLeadAccess } from "@/components/admin/crm/guards";
import { AssignPanel, NotePanel, OwnershipPanel, StatusPanel, TasksPanel } from "@/components/admin/crm/lead-actions";
import { LeadStatusBadge } from "@/components/admin/crm/shared";
import { sourceLabel } from "@/components/admin/crm/shared-utils";
import { formatDateIST, formatDateTimeIST, formatPaise } from "@/lib/format";
import { leadPreferencesSchema, TIMELINE_LABEL } from "@/features/crm/schema";
import { HttpError } from "@/server/security/api";

export const metadata: Metadata = { title: "Lead" };

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-[8.5rem_1fr] gap-3 border-b border-border py-2 text-sm last:border-0">
    <dt className="text-muted">{label}</dt>
    <dd className="min-w-0 break-words">{children}</dd>
  </div>
);

const DISPUTE_TONE = { OPEN: "warning", RESOLVED_KEEP: "neutral", RESOLVED_TRANSFER: "info", REJECTED: "neutral" } as const;

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireLeadAccess(`/admin/leads/${id}`);
  const data = await getLeadAdmin(actor, id).catch((e) => {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  });
  if (!data) notFound();
  const { lead, capabilities } = data;
  const [executives, options] = await Promise.all([
    capabilities.assign ? listExecutives(actor) : Promise.resolve([]),
    capabilities.assign && can(actor, "partner:read") ? leadFilterOptions(actor) : Promise.resolve({ partners: [] as { id: string; companyName: string }[] }),
  ]);
  const prefs = leadPreferencesSchema.safeParse(lead.preferences ?? {});
  const p = prefs.success ? prefs.data : null;
  const ownershipActive = !!lead.ownershipExpiresAt && lead.ownershipExpiresAt > new Date();

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Leads", href: "/admin/leads" }, { label: lead.name }]}
        title={lead.name}
        description={`Created ${formatDateTimeIST(lead.createdAt)} · score ${lead.score}`}
        actions={<LeadStatusBadge status={lead.status} />}
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <Panel title="Timeline">
            {data.timeline.length === 0 ? (
              <p className="text-sm text-muted">No activity yet.</p>
            ) : (
              <ol className="space-y-3">
                {data.timeline.map((t) => (
                  <li key={t.id} className="border-l-2 border-border-strong pl-3 text-sm">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="text-xs uppercase tracking-wider text-muted">{t.kind.replace(/_/g, " ")}</span>
                      <span className="text-xs text-muted">{formatDateTimeIST(t.at)}{t.actor ? ` · ${t.actor}` : ""}</span>
                    </p>
                    {t.body && <p className="mt-0.5 whitespace-pre-wrap break-words">{t.body}</p>}
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          {capabilities.write && (
            <Panel title="Add a note"><NotePanel leadId={lead.id} /></Panel>
          )}

          <Panel title="Tasks">
            <TasksPanel
              leadId={lead.id}
              canWrite={capabilities.write}
              tasks={data.tasks.map((t) => ({ ...t, dueAt: t.dueAt?.toISOString() ?? null, doneAt: t.doneAt?.toISOString() ?? null }))}
            />
          </Panel>

          <Panel title="Ownership disputes">
            {data.disputes.length === 0 ? (
              <p className="text-sm text-muted">No disputes raised for this lead.</p>
            ) : (
              <ul className="divide-y divide-border">
                {data.disputes.map((d) => (
                  <li key={d.id} className="py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={DISPUTE_TONE[d.status]}>{d.status.replace(/_/g, " ").toLowerCase()}</Badge>
                      <span className="text-muted">Raised by {d.partnerName} · {formatDateIST(d.createdAt)}</span>
                    </div>
                    {d.note && <p className="mt-1">{d.note}</p>}
                    {d.resolution && <p className="mt-1 text-muted">Resolution: {d.resolution}</p>}
                  </li>
                ))}
              </ul>
            )}
            {can(actor, "lead:dispute") && data.disputes.some((d) => d.status === "OPEN") && (
              <p className="mt-3 text-sm"><Link href="/admin/disputes?status=OPEN" className="underline underline-offset-2">Resolve in the disputes queue</Link></p>
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="Details">
            <dl>
              <Row label="Phone">{lead.phone ?? "—"}</Row>
              <Row label="Email">{lead.email ?? "—"}</Row>
              <Row label="Source">{sourceLabel(lead.source)}</Row>
              <Row label="Assigned to">{lead.assigneeName ?? "Unassigned"}</Row>
              <Row label="Partner">{lead.ownerPartner ? (can(actor, "partner:read") ? <Link className="underline underline-offset-2" href={`/admin/partners/${lead.ownerPartner.id}`}>{lead.ownerPartner.companyName}</Link> : lead.ownerPartner.companyName) : "—"}</Row>
              <Row label="Ownership">{lead.ownershipExpiresAt ? `${ownershipActive ? "Active until" : "Expired"} ${formatDateIST(lead.ownershipExpiresAt)}` : "—"}</Row>
              <Row label="First contact">{lead.firstContactedAt ? formatDateTimeIST(lead.firstContactedAt) : "Not yet"}</Row>
              {lead.lostReason && <Row label="Lost reason">{lead.lostReason}</Row>}
              <Row label="Projects">{data.interests.length ? data.interests.map((i) => i.name).join(", ") : "—"}</Row>
              {p && (
                <>
                  <Row label="Budget">{p.budgetMinPaise !== null || p.budgetMaxPaise !== null ? `${p.budgetMinPaise !== null ? formatPaise(p.budgetMinPaise) : "—"} to ${p.budgetMaxPaise !== null ? formatPaise(p.budgetMaxPaise) : "—"}` : "—"}</Row>
                  <Row label="Bedrooms">{p.bedrooms.length ? p.bedrooms.join(", ") : "—"}</Row>
                  <Row label="Locality">{p.locality || "—"}</Row>
                  <Row label="Timeline">{p.timeline ? TIMELINE_LABEL[p.timeline] : "—"}</Row>
                </>
              )}
            </dl>
          </Panel>

          <Panel title="Status">
            {capabilities.write ? <StatusPanel leadId={lead.id} status={lead.status} allowedNext={capabilities.allowedNext} /> : <p className="text-sm text-muted">You can view this lead but not change it.</p>}
          </Panel>

          {capabilities.assign && (
            <>
              <Panel title="Assignment">
                <AssignPanel leadId={lead.id} assigneeId={lead.assignedToId} executives={executives} />
                {data.assignments.length > 0 && (
                  <ul className="mt-4 space-y-1 border-t border-border pt-3 text-xs text-muted">
                    {data.assignments.slice(0, 5).map((a) => (
                      <li key={a.id}>{formatDateIST(a.createdAt)} · {a.assignee ?? "—"} ({a.method.toLowerCase().replace(/_/g, " ")}){a.by ? ` by ${a.by}` : ""}</li>
                    ))}
                  </ul>
                )}
              </Panel>
              <Panel title="Partner ownership">
                <OwnershipPanel leadId={lead.id} partners={options.partners} currentPartnerId={lead.ownerPartner?.id ?? null} hasOwner={!!lead.ownerPartner} />
              </Panel>
            </>
          )}

          <Panel title="Consent records">
            {data.consents.length === 0 ? (
              <p className="text-sm text-muted">No consent recorded.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {data.consents.map((c) => (
                  <li key={c.id}>
                    <p className="flex flex-wrap items-center gap-2">
                      <Badge tone={c.granted ? "success" : "danger"}>{c.granted ? "Granted" : "Withdrawn"}</Badge>
                      <span>{c.type.replace(/_/g, " ").toLowerCase()}</span>
                    </p>
                    <p className="text-xs text-muted">{formatDateTimeIST(c.createdAt)} · {c.source} · {c.textVersion}</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
