import type { Metadata } from "next";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, Notice } from "@/components/ui/status";
import { PageHeader, TextLink } from "@/components/partner/ui";
import { ClaimBadge, exactInr } from "@/components/bookings/status";
import { PAYOUT_COPY, TAX_COPY } from "@/features/bookings/labels";
import { orNotFound } from "@/features/partners/page-utils";
import { formatDateIST } from "@/lib/format";
import { requirePartner } from "@/server/auth/session";
import { listPartnerClaims } from "@/server/services/commissions";

export const metadata: Metadata = { title: "Commissions" };
export const dynamic = "force-dynamic";

export default async function PartnerCommissionsPage() {
  const actor = await requirePartner();
  const claims = await orNotFound(listPartnerClaims(actor));
  const outstanding = claims.filter((c) => c.status === "APPROVED" || c.status === "INVOICED").reduce((n, c) => n + c.outstandingPaise, 0);
  return (
    <>
      <PageHeader
        title="Commissions"
        intro="Claims drafted when a builder confirms a booking for one of your leads under an approved rule."
        action={
          // eslint-disable-next-line @next/next/no-html-link-for-pages -- file download
          <a href="/api/partner/commissions/statement" className={buttonClass({ variant: "outline" })}>Download statement (CSV)</a>
        }
      />
      <div className="mb-5 grid gap-3 md:grid-cols-2">
        <Notice tone="info">{PAYOUT_COPY}</Notice>
        <Notice tone="warning">{TAX_COPY}</Notice>
      </div>
      {claims.length > 0 && <p className="mb-4 text-sm">Approved and awaiting payment: <span className="font-medium tabular-nums">{exactInr(outstanding)}</span></p>}
      {claims.length === 0 ? (
        <EmptyState title="No commission claims yet" body="A claim is drafted automatically once a booking for your lead is confirmed and a commission rule applies to the project." />
      ) : (
        <div className="overflow-x-auto border border-border bg-surface">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">Your commission claims</caption>
            <thead>
              <tr className="border-b border-border-strong text-xs uppercase tracking-wider text-muted">
                <th scope="col" className="p-3 font-medium">Booking</th>
                <th scope="col" className="p-3 font-medium">Lead and project</th>
                <th scope="col" className="p-3 font-medium">Net amount</th>
                <th scope="col" className="p-3 font-medium">Status</th>
                <th scope="col" className="p-3 font-medium">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {claims.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className="p-3 font-medium"><TextLink href={`/partner/commissions/${c.id}`}>{c.bookingReference}</TextLink></th>
                  <td className="p-3">{c.leadName}<span className="block text-xs text-muted">{c.projectName}</span></td>
                  <td className="p-3 tabular-nums">{exactInr(c.netPaise)}</td>
                  <td className="p-3"><ClaimBadge status={c.status} /></td>
                  <td className="p-3">{formatDateIST(c.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
