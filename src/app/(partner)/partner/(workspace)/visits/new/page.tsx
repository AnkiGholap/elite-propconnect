import type { Metadata } from "next";
import { PageHeader } from "@/components/partner/ui";
import { VisitRequestForm } from "@/components/visits/visit-request-form";
import { orNotFound } from "@/features/partners/page-utils";
import { requirePartner } from "@/server/auth/session";
import { listLeadOptionsPartner, listProjectOptions } from "@/server/services/visits";

export const metadata: Metadata = { title: "Request a visit" };
export const dynamic = "force-dynamic";

export default async function NewPartnerVisitPage() {
  const actor = await requirePartner();
  const [leads, projects] = await orNotFound(Promise.all([listLeadOptionsPartner(actor), listProjectOptions(actor)]));
  return (
    <>
      <PageHeader title="Request a visit" intro="Choose one of your leads and a project. The sales team will confirm the time with you." />
      <VisitRequestForm base="/api/partner" leads={leads.map((l) => ({ id: l.id, name: l.name }))} projects={projects} redirectTo="/partner/visits" />
    </>
  );
}
