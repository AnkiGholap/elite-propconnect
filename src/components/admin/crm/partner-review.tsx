"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { callApi } from "@/components/admin/api";
import { Drawer, FormMessage, Labeled, inputClass, type Feedback } from "./shared";

type Action = "approve" | "reject" | "request_changes" | "suspend" | "reinstate";

const COPY: Record<Action, { label: string; needsNote: boolean; variant: "primary" | "outline" | "danger"; success: string; help: string }> = {
  approve: { label: "Approve", needsNote: false, variant: "primary", success: "Partner approved.", help: "The partner can register leads and use referral links straight away." },
  reject: { label: "Reject", needsNote: true, variant: "danger", success: "Partner rejected.", help: "The partner sees your note. This ends the application." },
  request_changes: { label: "Request changes", needsNote: true, variant: "outline", success: "Changes requested.", help: "The partner can edit and resubmit. Say exactly what to fix." },
  suspend: { label: "Suspend", needsNote: true, variant: "danger", success: "Partner suspended.", help: "Suspended partners cannot register leads; their referral links stop attributing." },
  reinstate: { label: "Reinstate", needsNote: false, variant: "primary", success: "Partner reinstated.", help: "Restores full access." },
};

export function ReviewPanel({ partnerId, actions, disabledReason }: { partnerId: string; actions: Action[]; disabledReason?: string }) {
  const router = useRouter();
  const [active, setActive] = useState<Action | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [fieldError, setFieldError] = useState<string | undefined>();

  if (disabledReason) return <p className="text-sm text-muted">{disabledReason}</p>;
  if (actions.length === 0) return <p className="text-sm text-muted">No review actions are available in this status.</p>;

  async function submit() {
    if (!active) return;
    setBusy(true);
    setFeedback(null);
    setFieldError(undefined);
    const res = await callApi(`/api/admin/partners/${partnerId}`, "POST", { action: active, ...(COPY[active].needsNote ? { note: note.trim() } : {}) });
    setBusy(false);
    if (res.ok) {
      setFeedback({ tone: "success", text: COPY[active].success });
      setActive(null);
      setNote("");
      router.refresh();
    } else {
      setFieldError(res.error.fields?.note);
      setFeedback({ tone: "danger", text: res.error.message });
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {actions.map((a) => (
          <Button key={a} variant={COPY[a].variant} onClick={() => { setFeedback(null); setNote(""); setActive(a); }}>{COPY[a].label}</Button>
        ))}
      </div>
      {!active && <FormMessage feedback={feedback} />}
      <Drawer open={!!active} onOpenChange={(o) => !o && setActive(null)} title={active ? COPY[active].label : ""} description={active ? COPY[active].help : undefined}>
        <div className="space-y-4">
          {active && COPY[active].needsNote && (
            <Labeled label="Note to the partner" error={fieldError} hint="At least 5 characters. Also stored in the audit log.">
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} maxLength={1000} aria-invalid={!!fieldError} className={`${inputClass} py-2`} />
            </Labeled>
          )}
          <FormMessage feedback={feedback} />
          <Button onClick={submit} disabled={busy || (!!active && COPY[active].needsNote && note.trim().length < 5)} variant={active ? COPY[active].variant : "primary"}>
            {busy ? "Saving…" : active ? `Confirm: ${COPY[active].label.toLowerCase()}` : "Confirm"}
          </Button>
        </div>
      </Drawer>
    </div>
  );
}

export function KycDocActions({ partnerId, docId, status, canReview }: { partnerId: string; docId: string; status: string; canReview: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  async function run(action: "verify_kyc" | "reject_kyc") {
    setBusy(action);
    setFeedback(null);
    const res = await callApi(`/api/admin/partners/${partnerId}`, "POST", { action, docId });
    setBusy(null);
    if (res.ok) router.refresh();
    else setFeedback({ tone: "danger", text: res.error.message });
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap gap-2">
        <a href={`/api/admin/partners/${partnerId}/kyc/${docId}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center rounded-[var(--radius)] border border-border-strong px-3 text-sm hover:bg-surface-2">
          View
        </a>
        {canReview && status !== "VERIFIED" && status !== "REJECTED" && (
          <>
            <Button size="sm" onClick={() => run("verify_kyc")} disabled={!!busy}>{busy === "verify_kyc" ? "Verifying…" : "Verify"}</Button>
            <Button size="sm" variant="outline" onClick={() => run("reject_kyc")} disabled={!!busy}>Reject</Button>
          </>
        )}
      </div>
      <FormMessage feedback={feedback} />
    </div>
  );
}

export function KycRequirementToggle({ initial }: { initial: boolean }) {
  const router = useRouter();
  const [required, setRequired] = useState(initial);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  async function save(next: boolean) {
    setBusy(true);
    setFeedback(null);
    const res = await callApi("/api/admin/settings", "PATCH", { "partner.kycRequired": next, ...(next ? {} : { confirmKycDisable: true }) });
    setBusy(false);
    if (res.ok) {
      setRequired(next);
      setOpen(false);
      setConfirm(false);
      setFeedback({ tone: "success", text: next ? "KYC verification is required again." : "KYC verification is no longer required for approval." });
      router.refresh();
    } else setFeedback({ tone: "danger", text: res.error.message });
  }

  return (
    <div className="space-y-3 text-sm">
      <p>
        KYC verification before approval is <strong>{required ? "required" : "not required"}</strong> platform-wide.
      </p>
      {required ? (
        <Button variant="outline" size="sm" onClick={() => { setFeedback(null); setOpen(true); }}>Turn off requirement…</Button>
      ) : (
        <Button variant="outline" size="sm" onClick={() => save(true)} disabled={busy}>Require KYC again</Button>
      )}
      <FormMessage feedback={feedback} />
      <Drawer open={open} onOpenChange={setOpen} title="Turn off KYC requirement" description="Applies to every partner application, not only this one.">
        <div className="space-y-4">
          <p className="border border-warning/50 bg-[#fbf0d9] p-3 text-sm text-warning" role="alert">
            Partners will be approved without a verified identity document. Use this only while no malware scanner is available and you have checked documents by another process. The change is recorded in the audit log.
          </p>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5 size-4" />
            <span>I understand partners can be approved without verified KYC.</span>
          </label>
          <FormMessage feedback={feedback} />
          <Button variant="danger" onClick={() => save(false)} disabled={!confirm || busy}>{busy ? "Saving…" : "Turn off requirement"}</Button>
        </div>
      </Drawer>
    </div>
  );
}
