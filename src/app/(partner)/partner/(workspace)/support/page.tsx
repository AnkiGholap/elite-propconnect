import type { Metadata } from "next";
import { Badge, EmptyState } from "@/components/ui/status";
import { SupportForm } from "@/components/partner/support";
import { Card, PageHeader, TextLink } from "@/components/partner/ui";
import { listTickets } from "@/features/partners/workspace";
import { formatDateIST } from "@/lib/format";
import { requirePartner } from "@/server/auth/session";

export const metadata: Metadata = { title: "Support" };

const TONE = { OPEN: "info", IN_PROGRESS: "warning", RESOLVED: "success", CLOSED: "neutral" } as const;

export default async function SupportPage() {
  const actor = await requirePartner();
  const tickets = await listTickets(actor);
  return (
    <>
      <PageHeader title="Help and support" intro="Ask the team a question or report a problem. Replies appear here." />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="New message"><SupportForm /></Card>
        <Card title="Your tickets">
          {tickets.length === 0 ? (
            <EmptyState title="No tickets yet" body="Messages you send will be listed here." />
          ) : (
            <ul className="divide-y divide-border">
              {tickets.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <TextLink href={`/partner/support/${t.id}`}>{t.subject}</TextLink>
                    <p className="text-xs text-muted">Updated {formatDateIST(t.updatedAt)}</p>
                  </div>
                  <Badge tone={TONE[t.status]}>{t.status.replace("_", " ").toLowerCase()}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
