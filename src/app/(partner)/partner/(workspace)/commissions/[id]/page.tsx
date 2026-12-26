import type { Metadata } from "next";
import { Notice } from "@/components/ui/status";
import { Card, DefinitionList, PageHeader } from "@/components/partner/ui";
import { PartnerSubmitClaim } from "@/components/finance/claim-actions";
import { ClaimBadge, exactInr } from "@/components/bookings/status";
import { PAYOUT_COPY, TAX_COPY } from "@/features/bookings/labels";
import { FORMULA, bpsToPercent } from "@/features/commissions/calc";
import { orNotFound } from "@/features/partners/page-utils";
import { formatDateTimeIST } from "@/lib/format";
import { requirePartner } from "@/server/auth/session";
import { getPartnerClaim } from "@/server/services/commissions";

export const metadata: Metadata = { title: "Commission claim" };
export const dynamic = "force-dynamic";

export default async function PartnerClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePartner();
  const c = await orNotFound(getPartnerClaim(actor, id));
  const snap = c.snapshot as { basisPaise?: string; rateBps?: number; trigger?: string; milestones?: { name: string }[] | null };
  const met = new Set(c.events.filter((e) => e.kind === "trigger_met").map((e) => (e.note ?? "").toLowerCase()));
  let blocked: string | null = null;
  if (snap.trigger === "AGREEMENT" && met.size === 0) blocked = "This claim can be submitted once the sales team records the agreement for sale.";
  if (snap.trigger === "MILESTONE") {
    const pending = (snap.milestones ?? []).filter((m) => !met.has(m.name.toLowerCase())).map((m) => m.name);
    if (pending.length) blocked = `Waiting for milestones: ${pending.join(", ")}.`;
  }
  return (
    <>
      <PageHeader eyebrow="Commission claim" title={c.bookingReference} intro={`${c.leadName} · ${c.projectName}`} action={<ClaimBadge status={c.status} />} />
      <div className="mb-5 grid gap-3 md:grid-cols-2">
        <Notice tone="info">{PAYOUT_COPY}</Notice>
        <Notice tone="warning">{TAX_COPY}</Notice>
      </div>
      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-5">
          {c.status === "DRAFT" && <Card title="Next step"><PartnerSubmitClaim claimId={c.id} blocked={blocked} /></Card>}
          <Card title="History">
            <ol className="space-y-3 border-l border-border-strong pl-5 text-sm">
              {c.events.map((e) => (
                <li key={e.id} className="relative">
                  <span aria-hidden className="absolute -left-[25px] top-1.5 size-2 rounded-full bg-burgundy" />
                  <p className="text-xs uppercase tracking-wider text-muted">{e.kind.replaceAll("_", " ")} · {formatDateTimeIST(e.createdAt)}</p>
                  {e.deltaPaise !== 0 && <p className="tabular-nums font-medium">{exactInr(e.deltaPaise)}</p>}
                  {e.note && <p className="whitespace-pre-line">{e.note}</p>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <div className="space-y-5">
          <Card title="Amounts">
            <DefinitionList items={[{ label: "Calculated", value: exactInr(c.amountPaise) }, { label: "Adjustments", value: exactInr(c.adjustmentsPaise) }, { label: "Net", value: exactInr(c.netPaise) }, { label: "Paid", value: exactInr(c.paidPaise) }]} />
          </Card>
          <Card title="How it was calculated">
            <DefinitionList items={[{ label: "Agreed price", value: snap.basisPaise ? exactInr(Number(snap.basisPaise)) : "" }, { label: "Rate", value: snap.rateBps !== undefined ? bpsToPercent(snap.rateBps) : "" }, { label: "Formula", value: FORMULA }]} />
            <p className="mt-3 text-xs text-muted">Fixed when the booking was confirmed; later rule changes do not alter it.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
