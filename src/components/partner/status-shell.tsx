import { Wordmark } from "@/components/brand";
import { Badge, Notice } from "@/components/ui/status";
import { PARTNER_STATUS_LABEL } from "@/features/partners/schema";
import type { getOwnPartner } from "@/server/services/partners";
import { OnboardingPanel, KycList } from "./onboarding";
import { SignOutButton } from "./shell";
import { SupportForm } from "./support";
import { Card } from "./ui";

type OwnPartner = Awaited<ReturnType<typeof getOwnPartner>>;

const COPY: Record<string, { title: string; body: string }> = {
  DRAFT: { title: "Finish your application", body: "Complete the steps below and submit them for review. Your workspace unlocks once the team approves your account." },
  CHANGES_REQUESTED: { title: "Changes requested", body: "The review team needs an update before they can approve your account. Make the changes below and submit again." },
  PENDING_REVIEW: { title: "Your application is under review", body: "The team is reviewing your details and documents. We will notify you here when there is a decision. You cannot edit the application while it is under review." },
  REJECTED: { title: "Application not approved", body: "Your application was not approved. If you believe this is a mistake, send the team a message below." },
  SUSPENDED: { title: "Account suspended", body: "Access to your partner workspace is paused. Send the team a message below to resolve this." },
};

export function StatusShell({ partner }: { partner: OwnPartner }) {
  const copy = COPY[partner.status] ?? COPY.DRAFT!;
  const editable = partner.status === "DRAFT" || partner.status === "CHANGES_REQUESTED";
  return (
    <div className="min-h-dvh bg-bg">
      <header data-surface="dark" className="flex h-14 items-center justify-between bg-burgundy px-4 text-ivory sm:px-8">
        <Wordmark href="/partner" className="text-xl text-ivory" />
        <SignOutButton className="flex min-h-11 items-center gap-2 px-3 text-sm hover:bg-white/10" />
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        <p className="mb-2 flex items-center gap-3 text-xs uppercase tracking-widest text-bronze">
          Channel partner <Badge tone={partner.status === "PENDING_REVIEW" ? "info" : partner.status === "DRAFT" || partner.status === "CHANGES_REQUESTED" ? "warning" : "danger"}>{PARTNER_STATUS_LABEL[partner.status]}</Badge>
        </p>
        <h1 className="font-display text-4xl sm:text-5xl">{copy.title}</h1>
        <p className="mt-3 max-w-2xl text-muted">{copy.body}</p>
        <div className="mt-8 space-y-6">
          {editable && <OnboardingPanel partner={partner} />}
          {partner.status === "PENDING_REVIEW" && (
            <Card title="Submitted documents">
              <KycList docs={partner.kyc} />
              {partner.kyc.some((d) => d.status === "PENDING_SCAN") && (
                <div className="mt-3"><Notice tone="warning">Some documents are waiting for a malware scan before the team can verify them.</Notice></div>
              )}
            </Card>
          )}
          {(partner.status === "REJECTED" || partner.status === "SUSPENDED") && (
            <>
              {partner.reviewNote && (
                <Notice tone="danger">
                  <strong className="block">Note from the review team</strong>
                  {partner.reviewNote}
                </Notice>
              )}
              <Card title="Contact the team"><SupportForm /></Card>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
