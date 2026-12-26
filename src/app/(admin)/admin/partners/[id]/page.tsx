import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader, Panel, TableShell, Td, Th } from "@/components/admin/page";
import { Badge, Notice } from "@/components/ui/status";
import { requirePermission } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { getPartnerForReview } from "@/server/services/partners";
import { getPartnerOverview } from "@/server/services/crm-admin";
import { HttpError } from "@/server/security/api";
import { CURRENT_AGREEMENT_VERSION, PARTNER_STATUS_LABEL } from "@/features/partners/schema";
import { KycDocActions, KycRequirementToggle, ReviewPanel } from "@/components/admin/crm/partner-review";
import { formatDateIST, formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Partner" };

const STATUS_TONE = { DRAFT: "neutral", PENDING_REVIEW: "warning", CHANGES_REQUESTED: "info", APPROVED: "success", REJECTED: "danger", SUSPENDED: "danger" } as const;
const KYC_TONE: Record<string, "neutral" | "warning" | "success" | "danger"> = { PENDING_SCAN: "warning", VERIFIED: "success", REJECTED: "danger" };
const KYC_LABEL: Record<string, string> = { PENDING_SCAN: "Pending scan", VERIFIED: "Verified", REJECTED: "Rejected" } as const;

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-[9rem_1fr] gap-3 border-b border-border py-2 text-sm last:border-0">
    <dt className="text-muted">{label}</dt>
    <dd className="min-w-0 break-words">{children}</dd>
  </div>
);

export default async function PartnerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("partner:read", `/admin/partners/${id}`);
  const partner = await getPartnerForReview(actor, id).catch((e) => {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  });
  if (!partner) notFound();
  const overview = await getPartnerOverview(actor, id);

  const canReview = can(actor, "partner:review");
  const canSuspend = can(actor, "partner:suspend");
  const own = partner.userId === actor.userId;
  const actions = [
    ...(canReview && partner.status === "PENDING_REVIEW" ? (["approve", "request_changes", "reject"] as const) : []),
    ...(canSuspend && partner.status === "APPROVED" ? (["suspend"] as const) : []),
    ...(canSuspend && partner.status === "SUSPENDED" ? (["reinstate"] as const) : []),
  ];
  const scannerOff = partner.scanner.state !== "configured";
  const pendingScan = partner.kycDocuments.filter((d) => d.status === "PENDING_SCAN").length;
  const verified = partner.kycDocuments.some((d) => d.status === "VERIFIED");
  const hasCurrentAgreement = partner.agreements.some((a) => a.version === CURRENT_AGREEMENT_VERSION);

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Partners", href: "/admin/partners" }, { label: partner.companyName }]}
        title={partner.companyName}
        description={`${partner.contactName} · ${partner.user.email}`}
        actions={<Badge tone={STATUS_TONE[partner.status]}>{PARTNER_STATUS_LABEL[partner.status]}</Badge>}
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <Panel title="Identity documents (KYC)">
            {scannerOff ? (
              <div className="mb-4">
                <Notice tone="warning">
                  <strong>No malware scanner is connected.</strong> {partner.scanner.reason ? `(${partner.scanner.reason}.) ` : ""}Uploaded documents stay in “Pending scan” and cannot be verified, because verification requires a clean scan.
                  {overview.kycRequired
                    ? " While KYC is required, partners cannot be approved. Connect a scanner, or an administrator can turn off the KYC requirement in Settings."
                    : " KYC is currently not required for approval, so this partner can be approved without a verified document."}
                </Notice>
              </div>
            ) : (
              <p className="mb-4 text-sm text-muted">Scanner connected ({partner.scanner.driver}). Each document is scanned again when you verify it.</p>
            )}
            {partner.kycDocuments.length === 0 ? (
              <p className="text-sm text-muted">The partner has not uploaded any documents.</p>
            ) : (
              <TableShell caption="KYC documents">
                <thead><tr><Th>Document</Th><Th>Uploaded</Th><Th>Status</Th><Th>Actions</Th></tr></thead>
                <tbody>
                  {partner.kycDocuments.map((d) => (
                    <tr key={d.id}>
                      <Td>{d.docType.replace(/_/g, " ")}<p className="text-xs text-muted">{d.mimeType} · {Math.max(1, Math.round(d.sizeBytes / 1024))} KB</p></Td>
                      <Td className="whitespace-nowrap">{formatDateIST(d.createdAt)}</Td>
                      <Td><Badge tone={KYC_TONE[d.status] ?? "neutral"}>{KYC_LABEL[d.status] ?? d.status}</Badge></Td>
                      <Td><KycDocActions partnerId={partner.id} docId={d.id} status={d.status} canReview={canReview && !own} /></Td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            )}
            {pendingScan > 0 && scannerOff && <p className="mt-3 text-xs text-muted">{pendingScan} document{pendingScan === 1 ? " is" : "s are"} waiting for a scan. Viewing a document is recorded in the audit log.</p>}
          </Panel>

          <Panel title="Agreement history">
            {partner.agreements.length === 0 ? (
              <p className="text-sm text-muted">No agreement accepted yet.</p>
            ) : (
              <TableShell caption="Agreement acceptances">
                <thead><tr><Th>Version</Th><Th>Accepted</Th><Th>IP address</Th></tr></thead>
                <tbody>
                  {partner.agreements.map((a) => (
                    <tr key={a.id}>
                      <Td>{a.version}{a.version === CURRENT_AGREEMENT_VERSION && <span className="ml-2"><Badge tone="success">Current</Badge></span>}</Td>
                      <Td className="whitespace-nowrap">{formatDateTimeIST(a.acceptedAt)}</Td>
                      <Td>{a.ipAddress ?? "—"}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            )}
          </Panel>

          {partner.reviewNote && (
            <Panel title="Latest review note">
              <p className="whitespace-pre-wrap text-sm">{partner.reviewNote}</p>
              <p className="mt-2 text-xs text-muted">{overview.reviewerName ?? "Reviewer"}{partner.reviewedAt ? ` · ${formatDateTimeIST(partner.reviewedAt)}` : ""}</p>
            </Panel>
          )}
        </div>

        <div className="space-y-6">
          <Panel title="Review">
            <div className="mb-4 space-y-1 text-sm">
              <p>{hasCurrentAgreement ? "Current agreement accepted." : "Current agreement not accepted yet."}</p>
              <p>{verified ? "At least one KYC document is verified." : "No verified KYC document."}</p>
            </div>
            <ReviewPanel
              partnerId={partner.id}
              actions={[...actions]}
              disabledReason={own && actions.length > 0 ? "You cannot review your own partner account. Another reviewer must do this." : undefined}
            />
          </Panel>

          <Panel title="Profile">
            <dl>
              <Row label="Phone">{partner.phone}</Row>
              <Row label="City">{partner.city ?? "—"}</Row>
              <Row label="Regions">{partner.serviceRegions.length ? partner.serviceRegions.join(", ") : "—"}</Row>
              <Row label="RERA number">{partner.reraNumber ?? "—"}</Row>
              <Row label="Referral code">{partner.referralCode}</Row>
              <Row label="Registered">{formatDateIST(partner.createdAt)}</Row>
              <Row label="Leads">{overview.leads}</Row>
              <Row label="Referral links">{overview.referralLinks} ({overview.referralClicks} clicks)</Row>
            </dl>
          </Panel>

          {can(actor, "settings:manage") && (
            <Panel title="KYC requirement">
              <KycRequirementToggle initial={overview.kycRequired} />
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
