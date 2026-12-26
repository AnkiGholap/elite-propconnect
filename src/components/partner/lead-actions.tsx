"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { SelectField, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { LEAD_STATUS_LABEL, type LeadStatusValue } from "@/features/crm/status";
import { api } from "./api";

export function StatusPanel({ leadId, next }: { leadId: string; next: LeadStatusValue[] }) {
  const router = useRouter();
  const [target, setTarget] = useState<LeadStatusValue | null>(null);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [reasonError, setReasonError] = useState<string | undefined>();

  if (next.length === 0) return <p className="text-sm text-muted">No further status changes are available for this lead.</p>;
  const progress = next.filter((s) => s !== "LOST");

  async function apply(status: LeadStatusValue, reason = "") {
    setBusy(true);
    setState(null);
    setReasonError(undefined);
    const res = await api(`/api/partner/leads/${leadId}/status`, { method: "PATCH", body: { status, reason } });
    setBusy(false);
    if (res.ok) {
      setTarget(null);
      setState({ tone: "success", text: `Status updated to ${LEAD_STATUS_LABEL[status]}.` });
      router.refresh();
    } else {
      setReasonError(res.fields.reason);
      setState({ tone: "danger", text: res.message });
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {progress.map((s) => (
          <Button key={s} type="button" disabled={busy} onClick={() => apply(s)}>Move to {LEAD_STATUS_LABEL[s].toLowerCase()}</Button>
        ))}
        {next.includes("LOST") && (
          <Button type="button" variant="outline" disabled={busy} onClick={() => setTarget(target === "LOST" ? null : "LOST")} aria-expanded={target === "LOST"}>Mark as lost</Button>
        )}
      </div>
      {target === "LOST" && (
        <form
          className="space-y-3 border border-border bg-surface-2 p-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            apply("LOST", String(new FormData(e.currentTarget).get("reason") ?? ""));
          }}
        >
          <TextArea name="reason" label="Reason (required)" required maxLength={500} error={reasonError} />
          <Button type="submit" variant="danger" disabled={busy}>{busy ? "Saving..." : "Confirm lost"}</Button>
        </form>
      )}
      {state && <Notice tone={state.tone}>{state.text}</Notice>}
    </div>
  );
}

const KIND_OPTIONS = [
  ["partner_note", "Note"],
  ["partner_call", "Call"],
  ["partner_whatsapp", "WhatsApp"],
  ["partner_meeting", "Meeting"],
] as const;

export function ActivityForm({ leadId }: { leadId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    setError(null);
    const res = await api(`/api/partner/leads/${leadId}/activities`, { body: { kind: f.get("kind"), body: f.get("body") } });
    setBusy(false);
    if (res.ok) {
      form.reset();
      router.refresh();
    } else setError(res.fields.body ?? res.message);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3" noValidate>
      <SelectField name="kind" label="Type" defaultValue="partner_note">
        {KIND_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </SelectField>
      <TextArea name="body" label="What happened?" required maxLength={1000} error={error ?? undefined} />
      <Button type="submit" variant="outline" disabled={busy}>{busy ? "Saving..." : "Add to timeline"}</Button>
    </form>
  );
}
