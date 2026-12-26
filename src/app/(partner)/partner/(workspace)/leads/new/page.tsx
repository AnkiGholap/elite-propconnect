import type { Metadata } from "next";
import { LeadForm } from "@/components/partner/lead-form";
import { PageHeader } from "@/components/partner/ui";
import { one } from "@/features/partners/page-utils";
import { requirePartner } from "@/server/auth/session";
import { listPartnerProjects } from "@/server/services/partners";

export const metadata: Metadata = { title: "Register a lead" };

export default async function NewLeadPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const actor = await requirePartner();
  const projects = await listPartnerProjects(actor);
  return (
    <>
      <PageHeader title="Register a lead" intro="Registering reserves this contact for you for the ownership window. A contact already registered by someone else cannot be added again." />
      <div className="max-w-3xl border border-border bg-surface p-5 sm:p-8">
        <LeadForm projects={projects.map((p) => ({ id: p.id, name: p.name, locality: p.location.locality, city: p.location.city }))} defaultProjectId={one(sp.project)} />
      </div>
    </>
  );
}
