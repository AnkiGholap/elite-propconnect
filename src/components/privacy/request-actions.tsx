"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import type { RequestType } from "@/features/privacy/schema";

type Action = "delete" | "optout" | "complete-access" | "reject";
const LABEL: Record<Action, string> = { delete: "Run deletion", optout: "Record opt-out", "complete-access": "Mark access fulfilled", reject: "Reject request" };
const CONFIRM: Partial<Record<Action, string>> = {
  delete: "This permanently anonymises every matching lead (name, phone, email, notes, activity text). Consent and audit evidence are kept. It cannot be undone.",
  optout: "This records that the person withdrew consent for phone, WhatsApp and email contact.",
};

export function RequestActions({ id, type, canExport }: { id: string; type: RequestType; canExport: boolean }) {
  const router = useRouter();
  const noteId = useId();
  const [pending, setPending] = useState<Action | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const primary: Action = type === "deletion" ? "delete" : type === "optout" ? "optout" : "complete-access";

  async function run() {
    if (!pending) return;
    if (pending === "reject" && !note.trim()) return setError("Enter a reason for rejecting this request.");
    setBusy(true);
    setError(null);
    const res = await callApi(`/api/admin/privacy/requests/${id}/${pending}`, "POST", { note: note.trim() || undefined });
    setBusy(false);
    if (!res.ok) return setError(res.error.fields?.note ?? res.error.message);
    setDone(`${LABEL[pending]} completed.`);
    setPending(null);
    setNote("");
    router.refresh();
  }

  async function download() {
    setBusy(true);
    setError(null);
    const res = await callApi<unknown>(`/api/admin/privacy/requests/${id}/export`, "POST");
    setBusy(false);
    if (!res.ok) return setError(res.error.message);
    const url = URL.createObjectURL(new Blob([JSON.stringify(res.data, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `data-package-${id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setDone("Data package downloaded.");
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {type === "access" && canExport && <Button type="button" variant="outline" disabled={busy} onClick={download}>Download data package (JSON)</Button>}
        <Button type="button" variant={primary === "delete" ? "danger" : "primary"} disabled={busy} onClick={() => { setPending(primary); setError(null); setDone(null); }}>{LABEL[primary]}</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => { setPending("reject"); setError(null); setDone(null); }}>{LABEL.reject}</Button>
      </div>
      {pending && (
        <div className="space-y-3 border border-border-strong bg-surface-2 p-4">
          <p className="font-medium">{LABEL[pending]}</p>
          {CONFIRM[pending] && <p className="text-sm">{CONFIRM[pending]}</p>}
          <div className="space-y-1.5">
            <label htmlFor={noteId} className="text-sm font-medium">{pending === "reject" ? "Reason (required)" : "Note (optional)"}</label>
            <textarea id={noteId} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} className="block min-h-20 w-full rounded-[var(--radius)] border border-border-strong bg-surface px-3 py-2 text-[15px]" />
          </div>
          <div className="flex gap-2">
            <Button type="button" variant={pending === "delete" ? "danger" : "primary"} disabled={busy} onClick={run}>{busy ? "Working…" : "Confirm"}</Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setPending(null)}>Cancel</Button>
          </div>
        </div>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      {done && <Notice tone="success">{done}</Notice>}
    </div>
  );
}
