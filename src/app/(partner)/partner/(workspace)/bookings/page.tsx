import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, Notice } from "@/components/ui/status";
import { PageHeader, TextLink } from "@/components/partner/ui";
import { BookingBadge, priceLabel } from "@/components/bookings/status";
import { BOOKING_NO_PAYMENT_COPY } from "@/features/bookings/labels";
import { orNotFound } from "@/features/partners/page-utils";
import { formatDateTimeIST } from "@/lib/format";
import { requirePartner } from "@/server/auth/session";
import { listPartnerBookings } from "@/server/services/bookings";

export const metadata: Metadata = { title: "Bookings" };
export const dynamic = "force-dynamic";

export default async function PartnerBookingsPage() {
  const actor = await requirePartner();
  const bookings = await orNotFound(listPartnerBookings(actor));
  return (
    <>
      <PageHeader title="Bookings" intro="Holds you requested and their builder confirmation status." action={<Link href="/partner/bookings/new" className={buttonClass()}>Request a hold</Link>} />
      <div className="mb-5"><Notice tone="info">{BOOKING_NO_PAYMENT_COPY}</Notice></div>
      {bookings.length === 0 ? (
        <EmptyState title="No bookings yet" body="Request a hold on an available unit for one of your leads." action={<Link href="/partner/bookings/new" className={buttonClass({ variant: "outline" })}>Request a hold</Link>} />
      ) : (
        <div className="overflow-x-auto border border-border bg-surface">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">Your bookings</caption>
            <thead>
              <tr className="border-b border-border-strong text-xs uppercase tracking-wider text-muted">
                <th scope="col" className="p-3 font-medium">Reference</th>
                <th scope="col" className="p-3 font-medium">Lead</th>
                <th scope="col" className="p-3 font-medium">Project and unit</th>
                <th scope="col" className="p-3 font-medium">Price</th>
                <th scope="col" className="p-3 font-medium">Status</th>
                <th scope="col" className="p-3 font-medium">Hold expires</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {bookings.map((b) => (
                <tr key={b.id}>
                  <th scope="row" className="p-3 font-medium"><TextLink href={`/partner/bookings/${b.id}`}>{b.reference}</TextLink></th>
                  <td className="p-3">{b.leadName}</td>
                  <td className="p-3">{b.projectName}<span className="block text-xs text-muted">{b.unit ? `Unit ${b.unit.code}` : ""}</span></td>
                  <td className="p-3 tabular-nums">{priceLabel(b.agreedPricePaise)}</td>
                  <td className="p-3"><BookingBadge status={b.status} /></td>
                  <td className="p-3">{b.status === "HELD" && b.holdExpiresAt ? formatDateTimeIST(b.holdExpiresAt) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
