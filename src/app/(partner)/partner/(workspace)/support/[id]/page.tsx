import type { Metadata } from "next";
import { Badge } from "@/components/ui/status";
import { TicketReplyForm } from "@/components/partner/support";
import { Card, PageHeader, TextLink } from "@/components/partner/ui";
import { orNotFound } from "@/features/partners/page-utils";
import { getTicket } from "@/features/partners/workspace";
import { formatDateTimeIST } from "@/lib/format";
import { requirePartner } from "@/server/auth/session";

export const metadata: Metadata = { title: "Support ticket" };

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePartner();
  const t = await orNotFound(getTicket(actor, id));
  return (
    <>
      <PageHeader eyebrow="Support ticket" title={t.subject} action={<Badge>{t.status.replace("_", " ").toLowerCase()}</Badge>} />
      <p className="mb-4 text-sm"><TextLink href="/partner/support">All tickets</TextLink></p>
      <div className="max-w-3xl space-y-4">
        <Card>
          <p className="text-xs uppercase tracking-wider text-muted">You · {formatDateTimeIST(t.createdAt)}</p>
          <p className="mt-1 whitespace-pre-line">{t.body}</p>
        </Card>
        {t.replies.map((r) => (
          <Card key={r.id} className={r.authorId === actor.userId ? "" : "border-burgundy/30 bg-surface-2"}>
            <p className="text-xs uppercase tracking-wider text-muted">{r.authorId === actor.userId ? "You" : "Support team"} · {formatDateTimeIST(r.createdAt)}</p>
            <p className="mt-1 whitespace-pre-line">{r.body}</p>
          </Card>
        ))}
        <Card title="Reply"><TicketReplyForm ticketId={t.id} closed={t.status === "CLOSED"} /></Card>
      </div>
    </>
  );
}
