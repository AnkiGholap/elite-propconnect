"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import { RETENTION_MIN_DAYS } from "@/features/privacy/schema";

export function RetentionForm({ initialDays }: { initialDays: number }) {
  const [days, setDays] = useState(String(initialDays));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const res = await callApi("/api/admin/privacy/retention", "PATCH", { retentionDays: Number(days) });
    setBusy(false);
    setMsg(res.ok ? { tone: "success", text: "Retention period saved." } : { tone: "danger", text: res.error.fields?.retentionDays ?? res.error.message });
  }

  return (
    <form onSubmit={save} className="flex flex-wrap items-end gap-3">
      <Field label="Retention period (days)" type="number" inputMode="numeric" min={RETENTION_MIN_DAYS} max={3650} value={days} onChange={(e) => setDays(e.target.value)} hint={`Closed (lost) leads with no activity for this long are anonymised. Minimum ${RETENTION_MIN_DAYS}.`} className="w-72 max-w-full" />
      <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
      {msg && <div className="w-full"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
    </form>
  );
}
