import type { Metadata } from "next";
import { PageHeader } from "@/components/partner/ui";
import { NewBookingForm } from "@/components/bookings/new-booking-form";
import { Notice } from "@/components/ui/status";
import { BOOKING_NO_PAYMENT_COPY } from "@/features/bookings/labels";
import { orNotFound } from "@/features/partners/page-utils";
import { requirePartner } from "@/server/auth/session";
import { listLeadOptionsPartner, listProjectOptions } from "@/server/services/visits";

export const metadata: Metadata = { title: "Request a hold" };
export const dynamic = "force-dynamic";

export default async function NewPartnerBookingPage() {
  const actor = await requirePartner();
  const [leads, projects] = await orNotFound(Promise.all([listLeadOptionsPartner(actor), listProjectOptions(actor)]));
  return (
    <>
      <PageHeader title="Request a hold" intro="Reserve an available unit for one of your leads while the builder confirms the booking." />
      <div className="mb-6 max-w-xl"><Notice tone="info">{BOOKING_NO_PAYMENT_COPY}</Notice></div>
      <NewBookingForm base="/api/partner" leads={leads.map((l) => ({ id: l.id, name: l.name }))} projects={projects} redirectBase="/partner/bookings" />
    </>
  );
}
