"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { callApi } from "@/components/admin/api";
import { formatDateIST } from "@/lib/format";
import { LEAD_STATUS_LABEL, type LeadStatusValue } from "@/features/crm/status";
import { Drawer, FormMessage, Labeled, inputClass, type Feedback } from "./shared";

function useAct(leadId: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  async function act(body: Record<string, unknown>, success: string): Promise<boolean> {
    setBusy(true);
    setFeedback(null);
    setFields({});
    const res = await callApi(`/api/admin/leads/${leadId}`, "POST", body);
    setBusy(false);
    if (res.ok) {
      setFeedback({ tone: "success", text: success });
      router.refresh();
      return true;
    }
    setFields(res.error.fields ?? {});
    setFeedback({ tone: "danger", text: res.error.message });
    return false;
  }
  return { busy, feedback, fields, act, setFeedback };
}

export function StatusPanel({ leadId, status, allowedNext }: { leadId: string; status: string; allowedNext: string[] }) {
  const { busy, feedback, fields, act } = useAct(leadId);
  const [next, setNext] = useState(allowedNext[0] ?? "");
  const [reason, setReason] = useState("");

  if (allowedNext.length === 0) {
    return <p className="text-sm text-muted">{status === "BOOKED" ? "This lead is booked; its status is final." : "No further status changes are available."}</p>;
  }
  const label = (s: string) => (status === "LOST" && s === "CONTACTED" ? "Reopen as contacted" : (LEAD_STATUS_LABEL[s as LeadStatusValue] ?? s));
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act({ action: "status", status: next, reason }, "Status updated.")) setReason("");
      }}
    >
      <Labeled label="Move to" error={fields.status}>
        <select value={next} onChange={(e) => setNext(e.target.value)} className={inputClass}>
          {allowedNext.map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </select>
      </Labeled>
      <Labeled label={next === "LOST" ? "Reason (required)" : "Note (optional)"} error={fields.reason}>
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} required={next === "LOST"} aria-invalid={!!fields.reason} className={inputClass} />
      </Labeled>
      {next === "BOOKED" && <p className="text-xs text-muted">Marking a lead as booked is final and starts the commission workflow.</p>}
      <FormMessage feedback={feedback} />
      <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Update status"}</Button>
    </form>
  );
}

export function NotePanel({ leadId }: { leadId: string }) {
  const { busy, feedback, act } = useAct(leadId);
  const [body, setBody] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act({ action: "note", body }, "Note added.")) setBody("");
      }}
    >
      <Labeled label="Internal note" hint="Visible to staff only, never to partners.">
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={2000} required className={`${inputClass} py-2`} />
      </Labeled>
      <FormMessage feedback={feedback} />
      <Button type="submit" variant="outline" disabled={busy || !body.trim()}>{busy ? "Saving…" : "Add note"}</Button>
    </form>
  );
}

export function AssignPanel({ leadId, assigneeId, executives }: { leadId: string; assigneeId: string | null; executives: { id: string; name: string }[] }) {
  const { busy, feedback, fields, act } = useAct(leadId);
  const [value, setValue] = useState(assigneeId ?? "auto");
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        await act(value === "auto" ? { action: "assign", auto: true } : { action: "assign", assigneeId: value }, "Assignment updated.");
      }}
    >
      <Labeled label="Assign to" error={fields.assigneeId}>
        <select value={value} onChange={(e) => setValue(e.target.value)} className={inputClass}>
          <option value="auto">Round-robin (next available executive)</option>
          {executives.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </Labeled>
      <FormMessage feedback={feedback} />
      <Button type="submit" variant="outline" disabled={busy}>{busy ? "Saving…" : assigneeId ? "Reassign" : "Assign"}</Button>
    </form>
  );
}

export function OwnershipPanel({ leadId, partners, currentPartnerId, hasOwner }: { leadId: string; partners: { id: string; companyName: string }[]; currentPartnerId: string | null; hasOwner: boolean }) {
  const { busy, feedback, fields, act } = useAct(leadId);
  const [days, setDays] = useState("30");
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  const [toPartnerId, setTo] = useState("");
  const [tReason, setTReason] = useState("");

  return (
    <div className="space-y-4">
      {hasOwner && (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act({ action: "extend", days: Number(days), reason }, "Ownership extended.")) setReason("");
          }}
        >
          <div className="grid grid-cols-3 gap-3">
            <Labeled label="Extend by (days)" error={fields.days}>
              <input type="number" min={1} max={730} value={days} onChange={(e) => setDays(e.target.value)} className={inputClass} />
            </Labeled>
            <div className="col-span-2">
              <Labeled label="Reason" error={fields.reason}>
                <input value={reason} onChange={(e) => setReason(e.target.value)} minLength={5} maxLength={500} required className={inputClass} />
              </Labeled>
            </div>
          </div>
          <Button type="submit" variant="outline" disabled={busy}>Extend ownership</Button>
        </form>
      )}
      <Button type="button" variant="ghost" onClick={() => setOpen(true)} disabled={partners.length === 0}>Transfer to another partner…</Button>
      {partners.length === 0 && <p className="text-xs text-muted">No approved partners available to transfer to.</p>}
      <FormMessage feedback={feedback} />
      <Drawer open={open} onOpenChange={setOpen} title="Transfer ownership" description="The new partner owns the lead for a fresh window. The previous partner is told only that the lead was reassigned after review.">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act({ action: "transfer", toPartnerId, reason: tReason }, "Ownership transferred.")) setOpen(false);
          }}
        >
          <Labeled label="New owner" error={fields.toPartnerId}>
            <select value={toPartnerId} onChange={(e) => setTo(e.target.value)} required className={inputClass}>
              <option value="">Select a partner</option>
              {partners.filter((p) => p.id !== currentPartnerId).map((p) => <option key={p.id} value={p.id}>{p.companyName}</option>)}
            </select>
          </Labeled>
          <Labeled label="Reason" error={fields.reason} hint="Recorded in the audit log.">
            <textarea value={tReason} onChange={(e) => setTReason(e.target.value)} rows={3} minLength={5} maxLength={500} required className={`${inputClass} py-2`} />
          </Labeled>
          <FormMessage feedback={feedback} />
          <Button type="submit" disabled={busy || !toPartnerId}>{busy ? "Transferring…" : "Transfer ownership"}</Button>
        </form>
      </Drawer>
    </div>
  );
}

export type TaskRow = { id: string; title: string; dueAt: string | null; doneAt: string | null; assignee: string | null };

export function TasksPanel({ leadId, tasks, canWrite }: { leadId: string; tasks: TaskRow[]; canWrite: boolean }) {
  const { busy, feedback, fields, act } = useAct(leadId);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  return (
    <div className="space-y-4">
      {tasks.length === 0 ? (
        <p className="text-sm text-muted">No tasks yet.</p>
      ) : (
        <ul className="divide-y divide-border border border-border">
          {tasks.map((t) => (
            <li key={t.id} className="flex items-start gap-3 p-3 text-sm">
              <input
                type="checkbox"
                checked={!!t.doneAt}
                disabled={!canWrite || busy}
                onChange={(e) => act({ action: "task_done", taskId: t.id, done: e.target.checked }, e.target.checked ? "Task completed." : "Task reopened.")}
                aria-label={`Mark "${t.title}" ${t.doneAt ? "not done" : "done"}`}
                className="mt-0.5 size-4"
              />
              <div className="min-w-0">
                <p className={t.doneAt ? "text-muted line-through" : ""}>{t.title}</p>
                <p className="text-xs text-muted">{t.assignee ?? "Unassigned"}{t.dueAt ? ` · due ${formatDateIST(t.dueAt)}` : ""}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act({ action: "task_create", title, dueAt: due ? new Date(`${due}T09:00:00+05:30`).toISOString() : null }, "Task added.")) {
              setTitle("");
              setDue("");
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
            <Labeled label="New task" error={fields.title}>
              <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required className={inputClass} />
            </Labeled>
            <Labeled label="Due date">
              <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={inputClass} />
            </Labeled>
          </div>
          <Button type="submit" variant="outline" disabled={busy || title.trim().length < 2}>Add task</Button>
        </form>
      )}
      <FormMessage feedback={feedback} />
    </div>
  );
}
