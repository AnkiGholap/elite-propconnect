"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, TextArea } from "@/components/ui/field";
import { Badge, Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import { fromIstInput, istDateTime, toIstInput, tomorrowIstInput } from "@/features/marketing/calendar";
import { CREATIVE_FORMATS, type CreativeFormat } from "@/features/marketing/constants";
import type { getPost } from "@/server/services/marketing-posts";
import { Modal, PostBadge, POST_LABEL } from "./ui";

type Post = Awaited<ReturnType<typeof getPost>>;
type Dlg = "schedule" | "reject" | "cancel" | "edit" | null;

const ACTION_LABEL: Record<string, string> = {
  "marketing.post.create": "Created",
  "marketing.post.edit": "Edited (approval reset)",
  "marketing.post.submit": "Submitted for review",
  "marketing.post.approve": "Approved",
  "marketing.post.reject": "Returned to draft",
  "marketing.post.schedule": "Scheduled",
  "marketing.post.reschedule": "Rescheduled",
  "marketing.post.cancel": "Cancelled",
  "marketing.post.manual_confirm": "Confirmed as posted manually",
  "marketing.post.published": "Published through the API",
};

export function PostDetail({ post }: { post: Post }) {
  const router = useRouter();
  const a = post.actions;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [when, setWhen] = useState(post.scheduledAt ? toIstInput(post.scheduledAt) : tomorrowIstInput());
  const [reason, setReason] = useState("");
  const [caption, setCaption] = useState(post.creative.caption);
  const [tags, setTags] = useState(post.creative.hashtags.join(" "));
  const [alt, setAlt] = useState(post.creative.altText);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);

  const fmt = CREATIVE_FORMATS[post.creative.format as CreativeFormat];

  async function act(action: string, body?: unknown, done?: string) {
    setBusy(true);
    setMsg(null);
    setFieldErr({});
    const r = await callApi(`/api/marketing/posts/${post.id}/${action}`, "POST", body ?? {});
    setBusy(false);
    if (!r.ok) {
      setFieldErr(r.error.fields ?? {});
      setMsg({ tone: "danger", text: r.error.message });
      return false;
    }
    setMsg({ tone: "success", text: done ?? "Done." });
    setDlg(null);
    router.refresh();
    return true;
  }

  async function saveEdit() {
    setBusy(true);
    setFieldErr({});
    const r = await callApi(`/api/marketing/posts/${post.id}`, "PATCH", { caption, hashtags: tags.split(/\s+/).filter(Boolean), altText: alt });
    setBusy(false);
    if (!r.ok) {
      setFieldErr(r.error.fields ?? {});
      return setMsg({ tone: "danger", text: r.error.message });
    }
    setDlg(null);
    setMsg({ tone: "success", text: "Saved. Any earlier approval or schedule was cleared." });
    router.refresh();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(post.pack.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setMsg({ tone: "danger", text: "Copy was blocked by the browser. Select the text and copy it manually." });
    }
  }

  const manual = post.channels.filter((c) => c.manual);
  const published = post.channels.some((c) => c.status === "PUBLISHED");

  return (
    <div className="space-y-6">
      <div aria-live="polite" className="space-y-3">
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        {post.status === "STALE" && <Notice tone="danger"><strong>Stale.</strong> {post.staleReason} This post will not publish. Create a new post from the current project version.</Notice>}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <PostBadge status={post.status} />
        <span className="text-sm text-muted">{post.scheduledAt ? `Scheduled for ${istDateTime(post.scheduledAt)} IST` : "Not scheduled"}</span>
        <span className="text-sm text-muted">Created {istDateTime(post.createdAt)} IST</span>
      </div>

      <div className="flex flex-wrap items-start gap-2">
        {a.canSubmit && <Button disabled={busy} onClick={() => act("submit", undefined, "Submitted for review.")}>Submit for review</Button>}
        {post.status === "IN_REVIEW" && (
          <>
            <Button disabled={busy || !a.canApprove} onClick={() => act("approve", undefined, "Approved.")} aria-describedby={a.approveBlockedReason ? "approve-why" : undefined}>Approve</Button>
            <Button variant="outline" disabled={busy || !a.canReject} onClick={() => setDlg("reject")}>Return to draft</Button>
          </>
        )}
        {a.canSchedule && <Button disabled={busy} onClick={() => setDlg("schedule")}>{post.status === "FAILED" ? "Retry with a new time" : "Schedule"}</Button>}
        {a.canReschedule && <Button variant="outline" disabled={busy} onClick={() => setDlg("schedule")}>Reschedule</Button>}
        {a.canEdit && <Button variant="outline" disabled={busy} onClick={() => setDlg("edit")}>Edit copy</Button>}
        {a.canCancel && <Button variant="outline" disabled={busy} onClick={() => setDlg("cancel")}>Cancel post</Button>}
      </div>
      {a.approveBlockedReason && <p id="approve-why" className="text-sm text-muted">{a.approveBlockedReason}</p>}
      {a.canEdit && ["APPROVED", "SCHEDULED", "IN_REVIEW"].includes(post.status) && <p className="text-xs text-muted">Editing returns the post to draft and clears its approval and schedule.</p>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <section aria-label="Creative" className="space-y-3">
          {post.creative.assetUrl ? (
            <figure>
              <div className="overflow-hidden border border-border bg-surface-2" style={{ aspectRatio: `${fmt?.width ?? 1}/${fmt?.height ?? 1}` }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={post.creative.assetUrl} alt={post.creative.altText} className="h-full w-full object-cover" />
              </div>
              <figcaption className="mt-1 text-xs text-muted">{post.creative.format} · built from project version {post.pack.projectVersion ?? "?"}. Alt text: {post.creative.altText}</figcaption>
            </figure>
          ) : (
            <Notice tone="warning">No exported image.</Notice>
          )}
        </section>

        <section aria-label="Text" className="space-y-3">
          <h2 className="text-2xl">Exact text</h2>
          <pre className="whitespace-pre-wrap border border-border bg-surface p-4 text-sm">{post.publishText}</pre>
          <p className="break-all text-xs text-muted">Landing page: {post.creative.landingUrl}</p>
        </section>
      </div>

      <section aria-labelledby="ch" className="border border-border bg-surface p-5">
        <h2 id="ch" className="mb-3 text-2xl">Channels</h2>
        <ul className="divide-y divide-border">
          {post.channels.map((c) => (
            <li key={c.id} className="space-y-1 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{c.label}</span>
                <PostBadge status={c.status} />
                {c.source === "API" && <Badge tone="success">Published via API</Badge>}
                {c.source === "MANUAL" && <Badge tone="warning">Manual</Badge>}
                {c.attempts > 0 && <span className="text-xs text-muted">{c.attempts} attempt(s)</span>}
              </div>
              {c.source === "MANUAL" && c.manualConfirmedAt && (
                <p className="text-muted">Posted manually by {c.manualConfirmedById} at {istDateTime(c.manualConfirmedAt)} IST. Not verified by the platform.</p>
              )}
              {c.source === "API" && c.publishedAt && <p className="text-muted">Published {istDateTime(c.publishedAt)} IST. Provider id {c.remoteId}.</p>}
              {c.permalink && <p><a href={c.permalink} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Open the live post</a></p>}
              {c.failureReason && <p className={c.status === "FAILED" ? "text-danger" : "text-muted"}>{c.status === "FAILED" ? "Failed: " : ""}{c.failureReason}</p>}
            </li>
          ))}
        </ul>
      </section>

      {manual.length > 0 && (
        <section aria-labelledby="pack" className="border border-border bg-surface p-5">
          <h2 id="pack" className="mb-1 text-2xl">WhatsApp posting pack</h2>
          <p className="mb-4 text-sm text-muted">WhatsApp Channel and Status have no publishing API. A person posts these by hand, then confirms below. Confirmation is recorded as manual and is not checked with WhatsApp.</p>
          {post.status !== "APPROVED" && post.status !== "SCHEDULED" && !published && <Notice tone="info">The pack unlocks once the post is approved.</Notice>}
          <div className="mt-3 flex flex-wrap gap-2">
            {post.pack.downloadUrl && <a href={post.pack.downloadUrl} download className="inline-flex min-h-11 items-center border border-border-strong px-5 text-sm font-medium hover:bg-surface-2">Download image</a>}
            <Button variant="outline" onClick={copy}>{copied ? "Copied" : "Copy caption"}</Button>
            <a href={post.pack.shareUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center border border-border-strong px-5 text-sm font-medium hover:bg-surface-2">Open WhatsApp share</a>
          </div>
          <ul className="mt-4 space-y-2">
            {manual.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="font-medium">{c.label}</span>
                {c.status === "PUBLISHED" ? <Badge tone="warning">Confirmed manually</Badge> : <Button size="sm" disabled={busy || !a.canConfirmManual} onClick={() => act("confirm-manual", { channel: c.channel }, `${c.label} confirmed as posted manually.`)}>I posted this</Button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="hist" className="border border-border bg-surface p-5">
        <h2 id="hist" className="mb-3 text-2xl">History</h2>
        {post.history.length === 0 ? <p className="text-sm text-muted">No recorded events.</p> : (
          <ol className="space-y-2 text-sm">
            {post.history.map((h, i) => (
              <li key={i} className="flex flex-wrap gap-x-3">
                <span className="w-44 shrink-0 tabular-nums text-muted">{istDateTime(h.at)} IST</span>
                <span>{ACTION_LABEL[h.action] ?? h.action}</span>
                <span className="text-muted">{h.actorId ? `by ${h.actorId}` : "system"}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="mt-3 text-xs text-muted">Current status: {POST_LABEL[post.status]}.</p>
      </section>

      <Modal open={dlg === "schedule"} onClose={() => setDlg(null)} title={post.status === "SCHEDULED" ? "Reschedule" : "Schedule"}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void act(post.status === "SCHEDULED" ? "reschedule" : "schedule", { scheduledAt: fromIstInput(when).toISOString() }, "Schedule saved."); }}>
          <Field label="Date and time (IST)" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} error={fieldErr.scheduledAt} required />
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save schedule"}</Button>
        </form>
      </Modal>
      <Modal open={dlg === "reject"} onClose={() => setDlg(null)} title="Return to draft">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void act("reject", { reason }, "Returned to draft."); }}>
          <TextArea label="What needs to change?" value={reason} onChange={(e) => setReason(e.target.value)} error={fieldErr.reason} required />
          <Button type="submit" disabled={busy}>Return to draft</Button>
        </form>
      </Modal>
      <Modal open={dlg === "cancel"} onClose={() => setDlg(null)} title="Cancel this post?">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void act("cancel", { reason: reason || undefined }, "Post cancelled."); }}>
          <p className="text-sm">Nothing has been published. A cancelled post cannot be restored.</p>
          <TextArea label="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button type="submit" variant="danger" disabled={busy}>Cancel post</Button>
        </form>
      </Modal>
      <Modal open={dlg === "edit"} onClose={() => setDlg(null)} title="Edit copy">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void saveEdit(); }}>
          <TextArea label="Caption" value={caption} onChange={(e) => setCaption(e.target.value)} error={fieldErr.caption} className="[&_textarea]:min-h-48" />
          <Field label="Hashtags" value={tags} onChange={(e) => setTags(e.target.value)} error={fieldErr.hashtags} />
          <Field label="Alt text" value={alt} onChange={(e) => setAlt(e.target.value)} error={fieldErr.altText} required />
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
        </form>
      </Modal>
    </div>
  );
}
