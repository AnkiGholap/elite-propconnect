import type { Metadata } from "next";
import Link from "next/link";
import { ActivityForm, StatusPanel } from "@/components/partner/lead-actions";
import { Badge, Notice } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { Card, DefinitionList, LeadStatusBadge, PageHeader, TextLink } from "@/components/partner/ui";
import { TIMELINE_LABEL } from "@/features/crm/schema";
import { orNotFound } from "@/features/partners/page-utils";
import { formatDateIST, formatDateTimeIST, formatPaise } from "@/lib/format";
import { requirePartner } from "@/server/auth/session";
import { getPartnerLead } from "@/server/services/leads";

export const metadata: Metadata = { title: "Lead" };

const KIND_LABEL: Record<string, string> = { created: "Registered", status: "Status", partner_note: "Note", partner_call: "Call", partner_whatsapp: "WhatsApp", partner_meeting: "Meeting", visit: "Site visit" };

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePartner();
  const lead = await orNotFound(getPartnerLead(actor, id));
  const p = lead.preferences;
  const budget = p.budgetMinPaise !== null || p.budgetMaxPaise !== null ? `${p.budgetMinPaise !== null ? formatPaise(p.budgetMinPaise) : "Any"} – ${p.budgetMaxPaise !== null ? formatPaise(p.budgetMaxPaise) : "Any"}` : "";

  return (
    <>
      <PageHeader
        eyebrow="Lead"
        title={lead.name}
        action={
          <div className="flex items-center gap-3">
            <LeadStatusBadge status={lead.status} />
            <Link href={`/partner/tasks?lead=${lead.id}`} className={buttonClass({ variant: "outline" })}>Add follow-up</Link>
          </div>
        }
      />
      {!lead.ownershipActive && (
        <div className="mb-5"><Notice tone="warning">Your ownership of this lead ended on {lead.ownershipExpiresAt ? formatDateIST(lead.ownershipExpiresAt) : "an earlier date"}. You can still view it, but updates are paused. Contact the sales team to extend it.</Notice></div>
      )}
      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-5">
          <Card title="Move forward">
            <StatusPanel leadId={lead.id} next={lead.allowedNext} />
            {lead.status === "LOST" && lead.lostReason && <p className="mt-3 text-sm"><span className="text-muted">Reason: </span>{lead.lostReason}</p>}
            <p className="mt-4 text-xs text-muted">Bookings are confirmed by the sales team, so &ldquo;Booked&rdquo; is set for you once a booking is verified.</p>
          </Card>
          <Card title="Timeline">
            {lead.ownershipActive && <div className="mb-5"><ActivityForm leadId={lead.id} /></div>}
            {lead.activities.length === 0 ? (
              <p className="text-sm text-muted">No activity yet.</p>
            ) : (
              <ol className="space-y-4 border-l border-border-strong pl-5">
                {lead.activities.map((a) => (
                  <li key={a.id} className="relative">
                    <span aria-hidden className="absolute -left-[25px] top-1.5 size-2 rounded-full bg-burgundy" />
                    <p className="text-xs uppercase tracking-wider text-muted">{KIND_LABEL[a.kind] ?? a.kind} · {formatDateTimeIST(a.createdAt)}</p>
                    {a.body && <p className="whitespace-pre-line">{a.body}</p>}
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
        <div className="space-y-5">
          <Card title="Contact">
            <DefinitionList items={[{ label: "Phone", value: lead.phone ?? "" }, { label: "Email", value: lead.email ?? "" }]} />
            <dl className="mt-4 grid grid-cols-2 gap-4">
              <div><dt className="text-xs uppercase tracking-wider text-muted">Score</dt><dd className="font-sans text-3xl font-medium">{lead.score}</dd></div>
              <div><dt className="text-xs uppercase tracking-wider text-muted">Owned until</dt><dd>{lead.ownershipExpiresAt ? formatDateIST(lead.ownershipExpiresAt) : "—"}</dd></div>
            </dl>
            <p className="mt-3 text-xs text-muted">The score reflects how complete the enquiry is, stated intent and pipeline progress only.</p>
          </Card>
          <Card title="Preferences">
            <DefinitionList
              items={[
                { label: "Budget", value: budget },
                { label: "Bedrooms", value: p.bedrooms.length ? p.bedrooms.map((b) => `${b} BHK`).join(", ") : "" },
                { label: "Property type", value: p.propertyTypes.map((t) => t.charAt(0) + t.slice(1).toLowerCase()).join(", ") },
                { label: "Locality", value: p.locality },
                { label: "Timeline", value: p.timeline ? TIMELINE_LABEL[p.timeline] : "" },
              ]}
            />
          </Card>
          <Card title="Projects of interest">
            {lead.interests.length === 0 ? <p className="text-sm text-muted">None selected.</p> : <ul className="space-y-1">{lead.interests.map((i) => <li key={i.projectId}><TextLink href={`/partner/projects/${i.projectId}`}>{i.name}</TextLink></li>)}</ul>}
          </Card>
          {lead.visits.length > 0 && (
            <Card title="Site visits">
              <ul className="space-y-2 text-sm">
                {lead.visits.map((v) => <li key={v.id} className="flex items-center justify-between gap-2"><span>{v.scheduledAt ? formatDateTimeIST(v.scheduledAt) : "Time to be confirmed"}</span><Badge>{v.status.toLowerCase()}</Badge></li>)}
              </ul>
            </Card>
          )}
          {lead.tasks.length > 0 && (
            <Card title="Follow-ups">
              <ul className="space-y-2 text-sm">
                {lead.tasks.map((t) => <li key={t.id} className={t.doneAt ? "text-muted line-through" : ""}>{t.title}{t.dueAt && <span className="block text-xs text-muted">{formatDateTimeIST(t.dueAt)}</span>}</li>)}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
