"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { callApi } from "@/components/admin/api";
import { Drawer, FormMessage, Labeled, inputClass, type Feedback } from "./shared";

const DECISIONS = {
  KEEP: { label: "Keep current owner", help: "The existing owner keeps the lead. The partner who raised the dispute is told the decision." },
  TRANSFER: { label: "Transfer to disputing partner", help: "Ownership moves to the partner who raised the dispute, with a fresh ownership window." },
  REJECT: { label: "Reject dispute", help: "The dispute is closed without changing ownership." },
} as const;

export function ResolveDispute({ disputeId, leadName }: { disputeId: string; leadName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [decision, setDecision] = useState<keyof typeof DECISIONS>("KEEP");
  const [resolution, setResolution] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [fieldError, setFieldError] = useState<string | undefined>();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    setFieldError(undefined);
    const res = await callApi(`/api/admin/disputes/${disputeId}`, "POST", { decision, resolution: resolution.trim() });
    setBusy(false);
    if (res.ok) {
      setOpen(false);
      setResolution("");
      router.refresh();
    } else {
      setFieldError(res.error.fields?.resolution);
      setFeedback({ tone: "danger", text: res.error.message });
    }
  }

  return (
    <>
      <Button size="sm" onClick={() => { setFeedback(null); setOpen(true); }}>Resolve</Button>
      <Drawer open={open} onOpenChange={setOpen} title="Resolve dispute" description={`Lead: ${leadName}`}>
        <form onSubmit={submit} className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Decision</legend>
            {(Object.keys(DECISIONS) as (keyof typeof DECISIONS)[]).map((d) => (
              <label key={d} className="flex items-start gap-3 border border-border p-3 text-sm has-[:checked]:border-burgundy">
                <input type="radio" name="decision" value={d} checked={decision === d} onChange={() => setDecision(d)} className="mt-0.5 size-4" />
                <span><span className="font-medium">{DECISIONS[d].label}</span><span className="block text-xs text-muted">{DECISIONS[d].help}</span></span>
              </label>
            ))}
          </fieldset>
          <Labeled label="Resolution notes" error={fieldError} hint="Shared with the partner who raised the dispute.">
            <textarea value={resolution} onChange={(e) => setResolution(e.target.value)} rows={4} minLength={5} maxLength={1000} required aria-invalid={!!fieldError} className={`${inputClass} py-2`} />
          </Labeled>
          <FormMessage feedback={feedback} />
          <Button type="submit" disabled={busy || resolution.trim().length < 5}>{busy ? "Saving…" : "Confirm decision"}</Button>
        </form>
      </Drawer>
    </>
  );
}
