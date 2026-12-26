"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import { OUTCOME_LABEL, VISIT_OUTCOMES } from "@/features/visits/schema";
import { isoToIstInput, istInputToIso, nowIstInput } from "@/features/visits/time";

type Mode = "schedule" | "reschedule" | "cancel" | "complete" | "no_show";
type Props = {
  visitId: string;
  status: string;
  scheduledAt: string | null;
  canClose: boolean;
  /** "/api/admin" for staff, "/api/partner" for partners. */
  base: "/api/admin" | "/api/partner";
};

const TITLE: Record<Mode, string> = { schedule: "Schedule visit", reschedule: "Reschedule", cancel: "Cancel visit", complete: "Complete visit", no_show: "Mark no-show" };

export function VisitActions({ visitId, status, scheduledAt, canClose, base }: Props) {
  const router = useRouter();
  const staff = base === "/api/admin";
  const [mode, setMode] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [link, setLink] = useState<string | null>(null);

  const open = (m: Mode) => {
    setMode(mode === m ? null : m);
    setMsg(null);
    setErrors({});
  };

  async function send(body: Record<string, unknown>, done: string) {
    setBusy(true);
    setMsg(null);
    setErrors({});
    const res = await callApi(`${base}/visits/${visitId}`, "PATCH", body);
    setBusy(false);
    if (!res.ok) {
      setErrors(res.error.fields ?? {});
      setMsg({ tone: "danger", text: res.error.message });
      return false;
    }
    setMode(null);
    setMsg({ tone: "success", text: done });
    router.refresh();
    return true;
  }

  async function issueLink() {
    setBusy(true);
    setMsg(null);
    const res = await callApi<{ path: string; expiresAt: string }>(`${base}/visits/${visitId}`, "PATCH", { action: "link" });
    setBusy(false);
    if (!res.ok) return setMsg({ tone: "danger", text: res.error.message });
    setLink(`${window.location.origin}${res.data.path}`);
    router.refresh();
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!mode) return;
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    if (mode === "schedule" || mode === "reschedule") {
      const iso = istInputToIso(text("when"));
      if (!iso) return setErrors({ scheduledAt: "Choose a date and time" });
      void send({ action: mode, scheduledAt: iso, ...(mode === "reschedule" ? { reason: text("reason") } : {}) }, mode === "schedule" ? "Visit scheduled." : "Visit rescheduled.");
    } else if (mode === "cancel") void send({ action: "cancel", reason: text("reason") }, "Visit cancelled.");
    else if (mode === "complete") void send({ action: "complete", outcome: text("outcome"), feedback: text("feedback") }, "Visit marked complete.");
    else void send({ action: "no_show", note: text("note") }, "Visit marked as no-show.");
  }

  const live = status === "SCHEDULED" || status === "RESCHEDULED";
  const buttons: Mode[] = [];
  if (staff && status === "REQUESTED") buttons.push("schedule", "cancel");
  if (live) {
    buttons.push("reschedule");
    if (staff && canClose) buttons.push("complete", "no_show");
    buttons.push("cancel");
  }
  if (!staff && status === "REQUESTED") buttons.push("cancel");
  if (buttons.length === 0 && !live) return <p className="text-sm text-muted">No actions available.</p>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {buttons.map((m) => (
          <Button key={m} type="button" size="sm" variant={m === "cancel" ? "outline" : "primary"} aria-expanded={mode === m} disabled={busy} onClick={() => open(m)}>
            {TITLE[m]}
          </Button>
        ))}
        {live && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={issueLink}>
            Customer confirm link
          </Button>
        )}
      </div>

      {mode && (
        <form onSubmit={onSubmit} noValidate className="space-y-3 border border-border-strong bg-surface-2 p-4" aria-label={TITLE[mode]}>
          {(mode === "schedule" || mode === "reschedule") && (
            <Field name="when" type="datetime-local" label="Date and time (IST)" required min={nowIstInput()} defaultValue={isoToIstInput(scheduledAt)} error={errors.scheduledAt} />
          )}
          {mode === "complete" && (
            <>
              <SelectField name="outcome" label="Outcome" defaultValue="INTERESTED" error={errors.outcome}>
                {VISIT_OUTCOMES.map((o) => <option key={o} value={o}>{OUTCOME_LABEL[o]}</option>)}
              </SelectField>
              <TextArea name="feedback" label="Customer feedback (optional)" maxLength={1500} error={errors.feedback} />
            </>
          )}
          {(mode === "reschedule" || mode === "cancel") && <TextArea name="reason" label="Reason (optional)" maxLength={500} error={errors.reason} />}
          {mode === "no_show" && <TextArea name="note" label="Note (optional)" maxLength={500} error={errors.note} />}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} variant={mode === "cancel" ? "danger" : "primary"}>{busy ? "Saving…" : `Confirm: ${TITLE[mode]}`}</Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setMode(null)}>Close</Button>
          </div>
        </form>
      )}

      {link && (
        <div className="space-y-1 border border-border-strong bg-surface p-3 text-sm">
          <p className="font-medium">Share this link with the customer</p>
          <input readOnly aria-label="Customer confirmation link" value={link} onFocus={(e) => e.currentTarget.select()} className="w-full border border-border-strong bg-surface px-2 py-2 text-xs" />
          <p className="text-xs text-muted">The link shows only their first name, the project and the visit time. It is shown once; issuing a new one replaces it.</p>
        </div>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </div>
  );
}
