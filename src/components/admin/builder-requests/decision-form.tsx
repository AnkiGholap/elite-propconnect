"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { callApi } from "@/components/admin/api";
import { FormMessage, Labeled, inputClass, type Feedback } from "@/components/admin/crm/shared";

export function RequestDecisionForm({ requestId, stale }: { requestId: string; stale: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"APPROVE" | "REJECT" | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [noteError, setNoteError] = useState<string | undefined>();

  async function decide(decision: "APPROVE" | "REJECT") {
    setNoteError(undefined);
    setFeedback(null);
    if (decision === "REJECT" && note.trim().length < 3) return setNoteError("Give the builder a reason (at least 3 characters).");
    setBusy(decision);
    const res = await callApi(`/api/admin/builder-requests/${requestId}`, "POST", { decision, note: note.trim() || undefined });
    setBusy(null);
    if (res.ok) {
      router.refresh();
      return;
    }
    setNoteError(res.error.fields?.note);
    setFeedback({ tone: "danger", text: res.error.message });
  }

  return (
    <form onSubmit={(e) => e.preventDefault()} className="space-y-4" noValidate>
      <Labeled label="Note to the builder" error={noteError} hint="Required when rejecting. Shown to the builder.">
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500} aria-invalid={!!noteError} className={`${inputClass} py-2`} />
      </Labeled>
      <FormMessage feedback={feedback} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy !== null || stale} onClick={() => decide("APPROVE")}>{busy === "APPROVE" ? "Applying…" : "Approve and apply"}</Button>
        <Button type="button" variant="outline" disabled={busy !== null} onClick={() => decide("REJECT")}>{busy === "REJECT" ? "Rejecting…" : "Reject"}</Button>
      </div>
    </form>
  );
}
