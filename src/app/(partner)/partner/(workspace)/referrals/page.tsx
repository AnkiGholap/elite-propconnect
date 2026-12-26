import { appOrigin } from "@/lib/app-origin";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { PageHeader } from "@/components/partner/ui";
import { ReferralPanel } from "@/components/partner/referrals";
import { listReferralLinks } from "@/features/partners/workspace";
import { requirePartner } from "@/server/auth/session";
import { listPartnerProjects } from "@/server/services/partners";

export const metadata: Metadata = { title: "Referral links" };

export default async function ReferralsPage() {
  const actor = await requirePartner();
  const [links, projects, h] = await Promise.all([listReferralLinks(actor), listPartnerProjects(actor), headers()]);
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  const origin = (process.env.APP_URL || process.env.VERCEL_URL ? appOrigin() : `${proto}://${host}`);
  return (
    <>
      <PageHeader title="Referral links" intro="Share a link so prospects who visit through it are attributed to you. A revoked link stops working immediately." />
      <ReferralPanel links={links} projects={projects.map((p) => ({ id: p.id, name: p.name }))} origin={origin} />
    </>
  );
}
