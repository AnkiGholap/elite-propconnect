"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, CircleAlert, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import type { ChecklistItem } from "@/features/cms/checklist";
import type { CmsKind } from "@/features/cms/schema";
import { formatDateTimeIST } from "@/lib/format";

export type WorkflowInfo = {
  status: "DRAFT" | "IN_REVIEW" | "PUBLISHED" | "ARCHIVED";
  workingState: "DRAFT" | "IN_REVIEW" | "PUBLISHED" | "ARCHIVED";
  hasPending: boolean;
  checklist: ChecklistItem[];
  revisions: { n: number; at: string; by: string | null; action: string; published: boolean }[];
  can: { write: boolean; publish: boolean; publishBlockedBySelf: boolean };
  publicPath: string;
  seoApproved: boolean;
};

const TONE = { DRAFT: "neutral", IN_REVIEW: "warning", PUBLISHED: "success", ARCHIVED: "danger" } as const;
const LABEL = { DRAFT: "Draft", IN_REVIEW: "In review", PUBLISHED: "Published", ARCHIVED: "Archived" } as const;
const segment = (kind: CmsKind) => (kind === "post" ? "posts" : kind === "page" ? "pages" : "localities");

const STATUS_ICON = { pass: Check, warn: TriangleAlert, fail: CircleAlert } as const;
const STATUS_TEXT = { pass: "Passed", warn: "Warning", fail: "Blocking" } as const;

export function WorkflowPanel({ kind, id, info, dirty, saveFirst }: { kind: CmsKind; id: string; info: WorkflowInfo; dirty: boolean; saveFirst: () => Promise<boolean> }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const blocking = info.checklist.filter((c) => c.status === "fail");
  const inReview = info.workingState === "IN_REVIEW";

  async function act(action: string, body?: unknown, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setMsg(null);
    if (dirty && action === "submit" && !(await saveFirst())) {
      setBusy(false);
      return;
    }
    const res = await callApi(`/api/admin/cms/${segment(kind)}/${id}/${action}`, "POST", body ?? {});
    setBusy(false);
    if (!res.ok) {
      const failing = res.error.fields ? Object.values(res.error.fields).join(" ") : "";
      setMsg({ tone: "danger", text: failing && res.error.code === "checklist_failed" ? `${res.error.message}. ${failing}` : res.error.message });
      return;
    }
    setMsg({ tone: "success", text: "Done." });
    router.refresh();
  }

  const publishReason = !info.can.publish
    ? "You need the publish permission."
    : !inReview
      ? "Submit the item for review first."
      : info.can.publishBlockedBySelf
        ? "A different person must publish content you last edited."
        : blocking.length
          ? "Resolve the blocking checklist items."
          : null;

  return (
    <aside aria-label="Publishing" className="h-fit space-y-5 border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={TONE[info.status]}>{LABEL[info.status]}</Badge>
        {info.hasPending && <Badge tone={inReview ? "warning" : "info"}>Pending {inReview ? "in review" : "draft"}</Badge>}
        {info.status === "PUBLISHED" && (
          <a href={info.publicPath} target="_blank" rel="noopener noreferrer" className="text-sm text-burgundy underline underline-offset-4">
            View live<span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </div>

      <section aria-labelledby="checklist-h">
        <h2 id="checklist-h" className="mb-2 text-xl">Content checklist</h2>
        <ul className="space-y-2 text-sm">
          {info.checklist.map((c) => {
            const Icon = STATUS_ICON[c.status];
            return (
              <li key={c.id} className="flex gap-2">
                <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${c.status === "pass" ? "text-success" : c.status === "warn" ? "text-warning" : "text-danger"}`} />
                <span>
                  <span className="font-medium">{c.label}</span>
                  <span className="sr-only"> - {STATUS_TEXT[c.status]}.</span>
                  <span className="block text-muted">{c.detail}</span>
                </span>
              </li>
            );
          })}
          <li className="flex gap-2">
            <span aria-hidden className="size-4 shrink-0" />
            <span className="text-muted">SEO approval: {info.seoApproved ? "approved" : "not yet approved"} (managed in the SEO centre).</span>
          </li>
        </ul>
      </section>

      {info.can.write && (
        <div className="flex flex-col gap-2">
          {(info.workingState === "DRAFT" || info.workingState === "ARCHIVED") && !(info.status === "PUBLISHED" && !info.hasPending) && (
            <Button type="button" disabled={busy} onClick={() => act("submit")}>Submit for review</Button>
          )}
          {info.hasPending && !inReview && (
            <Button type="button" variant="outline" disabled={busy} onClick={() => act("discard", {}, "Discard the pending draft? The live version stays as it is.")}>Discard pending draft</Button>
          )}
        </div>
      )}

      {info.can.publish && (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <Button type="button" disabled={busy || !!publishReason} aria-describedby="publish-reason" onClick={() => act("publish", {}, "Publish this version to the public website?")}>
            Publish
          </Button>
          {publishReason && <p id="publish-reason" className="text-xs text-muted">{publishReason}</p>}
          {inReview && <Button type="button" variant="outline" disabled={busy} onClick={() => act("return")}>Return to draft</Button>}
          {info.status === "PUBLISHED" && <Button type="button" variant="outline" disabled={busy} onClick={() => act("unpublish", {}, "Take this page offline?")}>Unpublish</Button>}
          {info.status !== "ARCHIVED" && <Button type="button" variant="ghost" disabled={busy} onClick={() => act("archive", {}, "Archive this item? It will be removed from the public site.")}>Archive</Button>}
        </div>
      )}

      <div aria-live="polite">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</div>

      <section aria-labelledby="history-h" className="border-t border-border pt-4">
        <h2 id="history-h" className="mb-2 text-xl">Version history</h2>
        {info.revisions.length === 0 ? (
          <p className="text-sm text-muted">No versions recorded yet.</p>
        ) : (
          <ol className="max-h-72 space-y-2 overflow-y-auto text-sm">
            {info.revisions.map((r) => (
              <li key={r.n} className="flex items-start justify-between gap-2">
                <span>
                  <span className="font-medium">v{r.n} · {r.action}</span>
                  {r.published && <span className="ml-1"><Badge tone="success">Live version</Badge></span>}
                  <span className="block text-xs text-muted">{formatDateTimeIST(r.at)}</span>
                </span>
                {r.published && info.can.publish && info.status === "PUBLISHED" && (
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => act("rollback", { revision: r.n }, `Restore version ${r.n} as the live version?`)}>
                    Restore<span className="sr-only"> version {r.n}</span>
                  </Button>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    </aside>
  );
}
