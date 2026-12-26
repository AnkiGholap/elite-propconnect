"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import { dayRangeUtc, fromIstInput, isBeyondLeadTime, istDay, istDateTime, istToUtc, monthGrid, todayIst, tomorrowIstInput, toIstInput, weekDays } from "@/features/marketing/calendar";
import { CREATIVE_FORMATS, MIN_SCHEDULE_LEAD_MS, type CreativeFormat } from "@/features/marketing/constants";
import type { PostSummary } from "@/server/services/marketing-posts";
import { Modal, PostBadge, POST_LABEL } from "./ui";

type Detail = { id: string; publishText: string; creative: { format: string; assetUrl: string | null; altText: string }; channels: { channel: string; label: string; status: string }[]; staleReason: string | null };
type Data = { scheduled: PostSummary[]; unscheduled: PostSummary[] };

const CHIP_TONE: Record<string, string> = {
  SCHEDULED: "border-info bg-surface text-info",
  PUBLISHING: "border-warning bg-surface text-warning",
  PUBLISHED: "border-success bg-surface text-success",
  FAILED: "border-danger bg-surface text-danger",
  STALE: "border-danger bg-surface text-danger border-dashed",
  CANCELLED: "border-border bg-surface text-muted line-through",
  DRAFT: "border-border-strong bg-surface text-text",
  IN_REVIEW: "border-warning bg-surface text-warning",
  APPROVED: "border-info bg-surface text-info",
};

const shiftDay = (day: string, n: number) => new Date(new Date(`${day}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const timeOf = (iso: string) => toIstInput(iso).slice(11);

export function CalendarView({ canDraft }: { canDraft: boolean }) {
  const [mode, setMode] = useState<"month" | "week">("month");
  const [anchor, setAnchor] = useState(todayIst());
  const [loaded, setLoaded] = useState<{ key: string; data: Data } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [selected, setSelected] = useState<PostSummary | null>(null);
  const [detailState, setDetailState] = useState<{ id: string; data: Detail } | null>(null);
  const [dialog, setDialog] = useState<{ post: PostSummary; value: string; error: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);

  const days = useMemo(() => {
    if (mode === "week") return weekDays(anchor);
    const [y, m] = anchor.split("-").map(Number);
    return monthGrid(y!, m! - 1);
  }, [mode, anchor]);
  const anchorMonth = anchor.slice(0, 7);

  const rangeKey = `${days[0]}_${days[days.length - 1]}`;
  const data = loaded?.key === rangeKey ? loaded.data : null;
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    const { from, to } = dayRangeUtc(days[0]!, days[days.length - 1]!);
    void callApi<Data>(`/api/marketing/posts?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`, "GET").then((r) => {
      if (!live) return;
      if (r.ok) {
        setLoaded({ key: rangeKey, data: r.data });
        setLoadError(null);
      } else setLoadError(r.error.message);
    });
    return () => {
      live = false;
    };
  }, [days, rangeKey, nonce]);

  const selectedId = selected?.id ?? null;
  const detail = detailState && detailState.id === selectedId ? detailState.data : null;
  useEffect(() => {
    if (!selectedId) return;
    let live = true;
    void callApi<Detail>(`/api/marketing/posts/${selectedId}`, "GET").then((r) => {
      if (live && r.ok) setDetailState({ id: selectedId, data: r.data });
    });
    return () => {
      live = false;
    };
  }, [selectedId]);

  const byDay = useMemo(() => {
    const m = new Map<string, PostSummary[]>();
    for (const p of data?.scheduled ?? []) {
      if (!p.scheduledAt) continue;
      const k = istDay(p.scheduledAt);
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    return m;
  }, [data]);

  function validate(p: PostSummary, at: Date): string | null {
    if (p.status === "STALE" || p.staleReason) return "This post is stale because the project changed. Refresh the content and get it approved again.";
    if (!["SCHEDULED", "APPROVED", "FAILED"].includes(p.status)) return "Only approved or scheduled posts can be given a time.";
    if (Number.isNaN(at.getTime())) return "Choose a valid date and time.";
    if (!isBeyondLeadTime(at, MIN_SCHEDULE_LEAD_MS)) return "Choose a time at least one minute in the future.";
    return null;
  }

  async function apply(p: PostSummary, at: Date): Promise<string | null> {
    const problem = validate(p, at);
    if (problem) return problem;
    setBusy(true);
    const action = p.status === "SCHEDULED" ? "reschedule" : "schedule";
    const r = await callApi(`/api/marketing/posts/${p.id}/${action}`, "POST", { scheduledAt: at.toISOString() });
    setBusy(false);
    if (!r.ok) return r.error.fields?.scheduledAt ?? r.error.message;
    setMsg({ tone: "success", text: `Post ${action === "schedule" ? "scheduled" : "rescheduled"} for ${istDateTime(at)} IST.` });
    reload();
    return null;
  }

  async function onDrop(day: string) {
    const p = [...(data?.scheduled ?? []), ...(data?.unscheduled ?? [])].find((x) => x.id === dragId);
    setDragId(null);
    if (!p || !canDraft) return;
    const time = p.scheduledAt ? timeOf(p.scheduledAt) : "10:00";
    const err = await apply(p, istToUtc(day, time));
    if (err) setMsg({ tone: "danger", text: err });
  }

  const draggable = (p: PostSummary) => canDraft && ["SCHEDULED", "APPROVED", "FAILED"].includes(p.status) && p.status !== "STALE";

  const title = mode === "month" ? new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${anchorMonth}-01T00:00:00Z`)) : `Week of ${new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${days[0]}T00:00:00Z`))}`;
  const step = (dir: 1 | -1) => {
    if (mode === "week") return setAnchor(shiftDay(anchor, 7 * dir));
    const [y, m] = anchor.split("-").map(Number);
    setAnchor(new Date(Date.UTC(y!, m! - 1 + dir, 1)).toISOString().slice(0, 10));
  };

  function Chip({ p }: { p: PostSummary }) {
    return (
      <button
        type="button"
        draggable={draggable(p)}
        onDragStart={() => setDragId(p.id)}
        onDragEnd={() => setDragId(null)}
        onClick={() => setSelected(p)}
        aria-label={`${p.projectName ?? "Post"}, ${POST_LABEL[p.status]}${p.scheduledAt ? ` at ${timeOf(p.scheduledAt)}` : ""}`}
        className={`block min-h-9 w-full truncate border-l-4 px-2 py-1 text-left text-xs ${CHIP_TONE[p.status] ?? ""} ${selected?.id === p.id ? "ring-2 ring-burgundy" : ""} ${draggable(p) ? "cursor-grab" : ""}`}
      >
        <span className="tabular-nums">{p.scheduledAt ? timeOf(p.scheduledAt) : ""}</span> {p.projectName ?? "Post"} · {POST_LABEL[p.status]}
      </button>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => step(-1)} aria-label="Previous">‹</Button>
          <h2 className="min-w-48 text-center text-2xl" aria-live="polite">{title}</h2>
          <Button variant="outline" size="sm" onClick={() => step(1)} aria-label="Next">›</Button>
          <Button variant="ghost" size="sm" onClick={() => setAnchor(todayIst())}>Today</Button>
        </div>
        <div role="group" aria-label="Calendar view" className="flex">
          {(["month", "week"] as const).map((m) => (
            <Button key={m} size="sm" variant={mode === m ? "primary" : "outline"} aria-pressed={mode === m} onClick={() => setMode(m)} className="rounded-none">{m === "month" ? "Month" : "Week"}</Button>
          ))}
        </div>
      </div>

      <div aria-live="polite">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</div>
      {loadError && <Notice tone="danger">{loadError} <button type="button" className="underline" onClick={reload}>Retry</button></Notice>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div>
          <div className="overflow-x-auto">
            <div className="min-w-[640px]">
              <div className="grid grid-cols-7 border-b border-border-strong text-xs uppercase tracking-wider text-muted">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="px-2 py-2">{d}</div>)}
              </div>
              <div className={`grid grid-cols-7 border-l border-border ${data ? "" : "opacity-60"}`} aria-busy={!data}>
                {days.map((d) => {
                  const items = byDay.get(d) ?? [];
                  const outside = mode === "month" && !d.startsWith(anchorMonth);
                  return (
                    <div
                      key={d}
                      onDragOver={(e) => canDraft && e.preventDefault()}
                      onDrop={() => void onDrop(d)}
                      className={`border-b border-r border-border p-1.5 ${mode === "week" ? "min-h-64" : "min-h-28"} ${outside ? "bg-surface-2/60 text-muted" : "bg-surface"} ${d === todayIst() ? "outline outline-2 -outline-offset-2 outline-burgundy" : ""}`}
                    >
                      <p className="mb-1 text-xs tabular-nums">{Number(d.slice(8))}</p>
                      <ul className="space-y-1">{items.map((p) => <li key={p.id}><Chip p={p} /></li>)}</ul>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          {data && data.scheduled.length === 0 && <p className="mt-3 text-sm text-muted">Nothing is scheduled in this range.</p>}
          {!data && !loadError && <p className="mt-3 text-sm text-muted" role="status">Loading posts…</p>}

          <section aria-labelledby="unsched" className="mt-6">
            <h2 id="unsched" className="mb-2 text-2xl">Not scheduled</h2>
            {data && data.unscheduled.length === 0 ? (
              <p className="text-sm text-muted">No drafts, reviews or approved posts are waiting for a time.</p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">{(data?.unscheduled ?? []).map((p) => <li key={p.id}><Chip p={p} /></li>)}</ul>
            )}
            <p className="mt-2 text-xs text-muted">Drag an approved post onto a day to schedule it for 10:00 IST, then adjust the time if needed.</p>
          </section>
        </div>

        <aside aria-label="Post preview" className="border border-border bg-surface p-4 lg:sticky lg:top-4 lg:self-start">
          {!selected ? (
            <p className="text-sm text-muted">Select a post to preview each channel.</p>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2"><PostBadge status={selected.status} /><Link href={`/admin/marketing/posts/${selected.id}`} className="text-sm underline underline-offset-2">Open post</Link></div>
              {selected.staleReason && <Notice tone="danger">{selected.staleReason}</Notice>}
              <p className="text-sm font-medium">{selected.projectName}</p>
              <p className="text-xs text-muted">{selected.scheduledAt ? `${istDateTime(selected.scheduledAt)} IST` : "No time set"}</p>
              {selected.creative.assetUrl ? <ChannelPreview format={selected.creative.format as CreativeFormat} src={selected.creative.assetUrl} alt={selected.creative.altText} channels={selected.channels.map((c) => c.channel)} /> : <p className="text-sm text-muted">No image.</p>}
              <div>
                <p className="mb-1 text-xs font-medium uppercase tracking-wider text-muted">Exact text sent</p>
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap border border-border bg-surface-2 p-2 text-xs">{detail ? detail.publishText : "Loading…"}</pre>
              </div>
              <ul className="flex flex-wrap gap-2 text-xs">{selected.channels.map((c) => <li key={c.channel} className="border border-border px-2 py-1">{c.label}: {POST_LABEL[c.status]}{c.source === "MANUAL" ? " (manual)" : ""}</li>)}</ul>
              {canDraft && ["SCHEDULED", "APPROVED", "FAILED"].includes(selected.status) && (
                <Button variant="outline" onClick={() => setDialog({ post: selected, value: selected.scheduledAt ? toIstInput(selected.scheduledAt) : tomorrowIstInput(), error: null })}>
                  {selected.status === "SCHEDULED" ? "Reschedule…" : "Schedule…"}
                </Button>
              )}
              {!canDraft && <p className="text-xs text-muted">Rescheduling needs marketing:draft.</p>}
            </div>
          )}
        </aside>
      </div>

      <Modal open={!!dialog} onClose={() => setDialog(null)} title={dialog?.post.status === "SCHEDULED" ? "Reschedule post" : "Schedule post"}>
        {dialog && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const err = await apply(dialog.post, fromIstInput(dialog.value));
              if (err) setDialog({ ...dialog, error: err });
              else setDialog(null);
            }}
          >
            <Field label="Date and time (IST)" type="datetime-local" value={dialog.value} onChange={(e) => setDialog({ ...dialog, value: e.target.value, error: null })} error={dialog.error ?? undefined} required />
            <div className="flex gap-2">
              <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
              <button type="button" className={buttonClass({ variant: "outline" })} onClick={() => setDialog(null)}>Cancel</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

function ChannelPreview({ format, src, alt, channels }: { format: CreativeFormat; src: string; alt: string; channels: string[] }) {
  const { width, height } = CREATIVE_FORMATS[format] ?? CREATIVE_FORMATS["1080x1080"];
  const frame = (ratio: string, caption: string) => (
    <figure>
      <div className="w-full overflow-hidden border border-border bg-surface-2" style={{ aspectRatio: ratio }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} className="h-full w-full object-cover" />
      </div>
      <figcaption className="mt-1 text-xs text-muted">{caption}</figcaption>
    </figure>
  );
  return (
    <div className="grid grid-cols-2 gap-2">
      {frame(`${width}/${height}`, `${width}×${height} as published`)}
      {channels.includes("INSTAGRAM") && frame("3/4", "Instagram profile grid crop (3:4)")}
    </div>
  );
}
