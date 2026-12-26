import type { Metadata } from "next";
import { KycList } from "@/components/partner/onboarding";
import { ProfileForm } from "@/components/partner/profile-form";
import { Card, DefinitionList, PageHeader } from "@/components/partner/ui";
import { formatDateTimeIST } from "@/lib/format";
import { requirePartner } from "@/server/auth/session";
import { getOwnPartner } from "@/server/services/partners";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const actor = await requirePartner();
  const p = await getOwnPartner(actor);
  const agreement = p.agreements.find((a) => a.version === p.currentAgreementVersion);
  return (
    <>
      <PageHeader title="Profile" intro="Your business details and account standing." />
      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <Card title="Business details"><ProfileForm partner={p} /></Card>
        <div className="space-y-5">
          <Card title="Account">
            <DefinitionList
              items={[
                { label: "Sign-in email", value: p.email ?? "" },
                { label: "Referral code", value: <span className="font-mono">{p.referralCode}</span> },
                { label: "Agreement", value: agreement ? `Accepted ${formatDateTimeIST(agreement.acceptedAt)}` : "Not accepted" },
              ]}
            />
          </Card>
          <Card title="KYC documents"><KycList docs={p.kyc} /></Card>
        </div>
      </div>
    </>
  );
}
