import type { Metadata } from "next";
import { EmptyState, Notice } from "@/components/ui/status";
import { PageHeader } from "@/components/partner/ui";
import { ClaimBadge, exactInr } from "@/components/bookings/status";
import { orNotFound } from "@/features/builder-portal/page-utils";
import { formatDateIST } from "@/lib/format";
import { requireBuilder } from "@/server/auth/session";
import { listBuilderClaims } from "@/server/services/builder-portal";

export const metadata: Metadata = { title: "Commissions" };
export const dynamic = "force-dynamic";

export default async function BuilderCommissionsPage() {
  const actor = await requireBuilder();
  const claims = await orNotFound(listBuilderClaims(actor));
  return (
    <>
      <PageHeader title="Commissions" intro="Status of commission claims raised against bookings on your projects. To report a milestone, open the booking." />
      <div className="mb-5"><Notice tone="info">Channel partners are shown only as an anonymous label. Claims are approved and paid by our finance team.</Notice></div>
      {claims.length === 0 ? (
        <EmptyState title="No commission claims" body="A claim appears here once a partner-referred booking on your project is confirmed." />
      ) : (
        <div className="overflow-x-auto border border-border bg-surface">
          <table className="w-full min-w-[42rem] text-left text-sm">
            <caption className="sr-only">Commission claims on your projects</caption>
            <thead>
              <tr className="border-b border-border-strong text-xs uppercase tracking-wider text-muted">
                <th scope="col" className="p-3 font-medium">Booking</th>
                <th scope="col" className="p-3 font-medium">Project and unit</th>
                <th scope="col" className="p-3 font-medium">Partner</th>
                <th scope="col" className="p-3 text-right font-medium">Amount</th>
                <th scope="col" className="p-3 font-medium">Status</th>
                <th scope="col" className="p-3 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {claims.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className="p-3 font-medium">{c.bookingReference}</th>
                  <td className="p-3">{c.projectName}<span className="block text-xs text-muted">{c.unitCode ? `Unit ${c.unitCode}` : ""}</span></td>
                  <td className="p-3">{c.partnerLabel}</td>
                  <td className="p-3 text-right tabular-nums">{exactInr(c.amountPaise)}</td>
                  <td className="p-3"><ClaimBadge status={c.status} /></td>
                  <td className="p-3">{formatDateIST(c.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
