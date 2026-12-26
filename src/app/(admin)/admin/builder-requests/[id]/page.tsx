import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Badge, Notice } from "@/components/ui/status";
import { PageHeader, Panel } from "@/components/admin/page";
import { RequestDecisionForm } from "@/components/admin/builder-requests/decision-form";
import { KIND_LABEL, STATUS_LABEL } from "@/features/builder-portal/schema";
import { formatDateTimeIST } from "@/lib/format";
import { getActor } from "@/server/auth/session";
import { ForbiddenError } from "@/server/permissions";
import { HttpError } from "@/server/security/api";
import { getBuilderRequestAdmin } from "@/server/services/builder-portal";

export const metadata: Metadata = { title: "Builder request" };
export const dynamic = "force-dynamic";

const TONE = { PENDING: "warning", APPROVED: "success", REJECTED: "danger" } as const;

export default async function BuilderRequestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await getActor();
  const { id } = await params;
  if (!actor) redirect(`/login?next=/admin/builder-requests/${id}`);
  let r: Awaited<ReturnType<typeof getBuilderRequestAdmin>>;
  try {
    r = await getBuilderRequestAdmin(actor, id);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) notFound();
    if (e instanceof ForbiddenError) redirect("/forbidden");
    throw e;
  }

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Builder requests", href: "/admin/builder-requests" }, { label: KIND_LABEL[r.kind] }]}
        title={KIND_LABEL[r.kind]}
        description={`${r.builderName} · ${r.projectName}`}
        actions={<Badge tone={TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>}
      />
      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-5">
          <Panel title="Proposed change">
            {r.stale && <div className="mb-4"><Notice tone="warning">{r.stale}</Notice></div>}
            {r.diff.length === 0 ? (
              <p className="text-muted">The request contents could not be shown.</p>
            ) : (
              <div className="divide-y divide-border">
                {r.diff.map((d) => (
                  <div key={d.label} className="grid gap-2 py-3 sm:grid-cols-[10rem_1fr]">
                    <p className="text-xs font-medium uppercase tracking-wider text-muted">{d.label}</p>
                    <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                      {d.from !== null && (
                        <div className="border border-danger/30 bg-[#fbeeee] p-2.5">
                          <p className="text-xs text-muted">Now</p>
                          <p className="whitespace-pre-line break-words text-sm">{d.from || "Empty"}</p>
                        </div>
                      )}
                      <div className={`border border-success/30 bg-[#e6f2ec] p-2.5 ${d.from === null ? "sm:col-span-2" : ""}`}>
                        <p className="text-xs text-muted">{d.from === null ? "Details" : "Proposed"}</p>
                        <p className="whitespace-pre-line break-words text-sm">{d.to}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {r.reason && <p className="mt-4 border-l-2 border-border-strong pl-3 text-sm"><span className="font-medium">Builder note:</span> {r.reason}</p>}
          </Panel>
        </div>
        <div className="space-y-5">
          <Panel title="Details">
            <dl className="space-y-3 text-sm">
              <div><dt className="text-xs uppercase tracking-wider text-muted">Sent by</dt><dd>{r.requestedBy}</dd></div>
              <div><dt className="text-xs uppercase tracking-wider text-muted">Sent</dt><dd>{formatDateTimeIST(r.createdAt)}</dd></div>
              {r.reviewedAt && <div><dt className="text-xs uppercase tracking-wider text-muted">Reviewed by</dt><dd>{r.reviewedBy ?? "Staff"} · {formatDateTimeIST(r.reviewedAt)}</dd></div>}
              {r.reviewNote && <div><dt className="text-xs uppercase tracking-wider text-muted">Review note</dt><dd>{r.reviewNote}</dd></div>}
            </dl>
          </Panel>
          {r.status === "PENDING" && (
            <Panel title="Decision">
              {r.isOwnRequest ? <Notice tone="warning">You sent this request, so someone else must review it.</Notice> : <RequestDecisionForm requestId={r.id} stale={!!r.stale} />}
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
