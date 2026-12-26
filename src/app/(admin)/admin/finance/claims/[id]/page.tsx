import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/session";
import { getClaimStaff } from "@/server/services/commissions";
import { HttpError } from "@/server/security/api";
import { can } from "@/server/permissions";
import { PageHeader, Panel } from "@/components/admin/page";
import { ClaimActions } from "@/components/finance/claim-actions";
import { ClaimBadge, exactInr } from "@/components/bookings/status";
import { Notice } from "@/components/ui/status";
import { PAYOUT_COPY, TAX_COPY } from "@/features/bookings/labels";
import { FORMULA, bpsToPercent } from "@/features/commissions/calc";
import { formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Commission claim" };
export const dynamic = "force-dynamic";

export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("finance:read", `/admin/finance/claims/${id}`);
  const c = await getClaimStaff(actor, id).catch((e) => {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  });
  const snap = c.snapshot as { basisPaise?: string; rateBps?: number; trigger?: string; ruleVersionNumber?: number; milestones?: { name: string }[] | null };
  const metMilestones = new Set(c.events.filter((e) => e.kind === "trigger_met").map((e) => (e.note ?? "").toLowerCase()));
  const pendingMilestones = snap.trigger === "MILESTONE" ? (snap.milestones ?? []).map((m) => m.name).filter((n) => !metMilestones.has(n.toLowerCase())) : [];

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Finance", href: "/admin/finance" }, { label: `Claim ${c.bookingReference}` }]}
        title={`Claim for ${c.bookingReference}`}
        description={`${c.partnerName} · ${c.projectName}`}
        actions={<ClaimBadge status={c.status} />}
      />
      <div className="mb-5 grid gap-3 md:grid-cols-2">
        <Notice tone="info">{PAYOUT_COPY}</Notice>
        <Notice tone="warning">{TAX_COPY}</Notice>
      </div>
      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-5">
          <Panel title="Actions">
            <ClaimActions
              claimId={c.id}
              status={c.status}
              outstandingPaise={c.outstandingPaise}
              milestones={pendingMilestones}
              perms={{ submit: can(actor, "commission:claim:submit"), approve: can(actor, "commission:claim:approve"), payout: can(actor, "payout:approve"), isSubmitter: c.submittedById === actor.userId }}
            />
          </Panel>
          <Panel title="Ledger">
            <ol className="space-y-3 border-l border-border-strong pl-5 text-sm">
              {c.events.map((e) => (
                <li key={e.id} className="relative">
                  <span aria-hidden className="absolute -left-[25px] top-1.5 size-2 rounded-full bg-burgundy" />
                  <p className="text-xs uppercase tracking-wider text-muted">{e.kind.replaceAll("_", " ")} · {formatDateTimeIST(e.createdAt)}</p>
                  {e.deltaPaise !== 0 && <p className="tabular-nums font-medium">{e.deltaPaise > 0 ? "+" : ""}{exactInr(e.deltaPaise)}</p>}
                  {e.note && <p className="whitespace-pre-line">{e.note}</p>}
                </li>
              ))}
            </ol>
          </Panel>
        </div>
        <div className="space-y-5">
          <Panel title="Amounts">
            <dl className="space-y-3 text-sm">
              <div><dt className="text-xs uppercase tracking-wider text-muted">Calculated</dt><dd className="tabular-nums">{exactInr(c.amountPaise)}</dd></div>
              <div><dt className="text-xs uppercase tracking-wider text-muted">Adjustments</dt><dd className="tabular-nums">{exactInr(c.adjustmentsPaise)}</dd></div>
              <div><dt className="text-xs uppercase tracking-wider text-muted">Net payable</dt><dd className="font-sans text-2xl font-medium tabular-nums">{exactInr(c.netPaise)}</dd></div>
              <div><dt className="text-xs uppercase tracking-wider text-muted">Paid so far</dt><dd className="tabular-nums">{exactInr(c.paidPaise)}</dd></div>
              <div><dt className="text-xs uppercase tracking-wider text-muted">Outstanding</dt><dd className="tabular-nums">{exactInr(c.outstandingPaise)}</dd></div>
            </dl>
          </Panel>
          <Panel title="Calculation snapshot">
            <dl className="space-y-3 text-sm">
              <div><dt className="text-xs uppercase tracking-wider text-muted">Agreed price (basis)</dt><dd className="tabular-nums">{snap.basisPaise ? exactInr(Number(snap.basisPaise)) : "Not recorded"}</dd></div>
              <div><dt className="text-xs uppercase tracking-wider text-muted">Rate</dt><dd>{snap.rateBps !== undefined ? bpsToPercent(snap.rateBps) : "Not recorded"} (rule version {snap.ruleVersionNumber ?? "?"})</dd></div>
              <div><dt className="text-xs uppercase tracking-wider text-muted">Trigger</dt><dd>{snap.trigger ?? "Not recorded"}</dd></div>
              <div><dt className="text-xs uppercase tracking-wider text-muted">Formula</dt><dd className="break-words">{FORMULA}</dd></div>
            </dl>
            <p className="mt-3 text-xs text-muted">This snapshot never changes, even if the rule is edited later.</p>
          </Panel>
          {c.invoices.length > 0 && (
            <Panel title="Invoices">
              <ul className="space-y-2 text-sm">
                {c.invoices.map((i) => <li key={i.id}>{i.number}: {exactInr(i.amountPaise)} + tax {exactInr(i.taxPaise)}</li>)}
              </ul>
            </Panel>
          )}
          {c.payouts.length > 0 && (
            <Panel title="Payout records">
              <ul className="space-y-2 text-sm">
                {c.payouts.map((p) => <li key={p.id}>{exactInr(p.amountPaise)}<span className="block text-xs text-muted">{p.reference} · {p.paidAt ? formatDateTimeIST(p.paidAt) : "date not set"}</span></li>)}
              </ul>
            </Panel>
          )}
          <Link href={`/admin/bookings/${c.bookingId}`} className="text-sm underline underline-offset-4">Open booking</Link>
        </div>
      </div>
    </>
  );
}
