import type { Metadata } from "next";
import { PartnerShell } from "@/components/partner/shell";
import { StatusShell } from "@/components/partner/status-shell";
import { requirePartner } from "@/server/auth/session";
import { getOwnPartner } from "@/server/services/partners";
import { unreadCount } from "@/server/services/notifications";

export const metadata: Metadata = { title: { default: "Partner workspace", template: "%s · Partner workspace" }, robots: { index: false, follow: false } };

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePartner();
  const partner = await getOwnPartner(actor);
  if (partner.status !== "APPROVED") return <StatusShell partner={partner} />;
  const unread = await unreadCount(actor);
  return (
    <PartnerShell partnerName={partner.companyName} unread={unread}>
      {children}
    </PartnerShell>
  );
}
