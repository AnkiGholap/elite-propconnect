import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader, Panel } from "@/components/admin/page";
import { Badge } from "@/components/ui/status";
import { requirePermission } from "@/server/auth/session";
import { getTicketStaff } from "@/server/services/crm-admin";
import { HttpError } from "@/server/security/api";
import { ReplyForm, TicketControls } from "@/components/admin/crm/ticket-actions";
import { formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Support ticket" };

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("support:manage", `/admin/support/${id}`);
  const t = await getTicketStaff(actor, id).catch((e) => {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  });
  if (!t) notFound();

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Support", href: "/admin/support" }, { label: t.subject }]}
        title={t.subject}
        description={`From ${t.from} · opened ${formatDateTimeIST(t.createdAt)}`}
        actions={<Badge tone={t.status === "RESOLVED" ? "success" : t.status === "CLOSED" ? "neutral" : "warning"}>{t.status.replace("_", " ").toLowerCase()}</Badge>}
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <Panel title="Conversation">
            <ol className="space-y-4">
              <li className="border border-border bg-surface-2 p-4 text-sm">
                <p className="mb-1 text-xs text-muted">{t.from} · {formatDateTimeIST(t.createdAt)}</p>
                <p className="whitespace-pre-wrap break-words">{t.body}</p>
              </li>
              {t.replies.map((r) => (
                <li key={r.id} className={`border p-4 text-sm ${r.staff ? "border-burgundy/30 bg-surface" : "border-border bg-surface-2"}`}>
                  <p className="mb-1 text-xs text-muted">{r.author}{r.staff ? " (staff)" : ""} · {formatDateTimeIST(r.at)}</p>
                  <p className="whitespace-pre-wrap break-words">{r.body}</p>
                </li>
              ))}
            </ol>
          </Panel>
          <Panel title="Reply"><ReplyForm ticketId={t.id} closed={t.status === "CLOSED"} /></Panel>
        </div>
        <Panel title="Manage"><TicketControls ticketId={t.id} status={t.status} assigneeId={t.assigneeId} assignable={t.assignable} /></Panel>
      </div>
    </>
  );
}
