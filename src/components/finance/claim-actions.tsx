"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import { nowIstInput } from "@/features/visits/time";

type Mode = "submit" | "trigger_met" | "approve" | "reject" | "invoice" | "adjust" | "reverse" | "payout";
const TITLE: Record<Mode, string> = {
  submit: "Submit claim",
  trigger_met: "Record trigger reached",
  approve: "Approve",
  reject: "Reject",
  invoice: "Record invoice",
  adjust: "Adjust amount",
  reverse: "Reverse claim",
  payout: "Record payout",
};

export type ClaimPermissions = { submit: boolean; approve: boolean; payout: boolean; isSubmitter: boolean };
type Props = {
  claimId: string;
  status: string;
  outstandingPaise: number;
  milestones: string[];
  perms: ClaimPermissions;
};

const toPaise = (rupees: string): number | null => {
  const n = Number(rupees.replace(/,/g, ""));
  return Number.isFinite(n) && n !== 0 ? Math.round(n * 100) : null;
};

export function ClaimActions({ claimId, status, outstandingPaise, milestones, perms }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const modes: Mode[] = [];
  if (status === "DRAFT" && perms.submit) modes.push("submit", "trigger_met");
  if (status === "SUBMITTED" && perms.approve && !perms.isSubmitter) modes.push("approve", "reject", "adjust");
  if (status === "APPROVED" && perms.approve) modes.push("invoice", ...(perms.isSubmitter ? [] : (["adjust", "reverse"] as Mode[])));
  if (status === "INVOICED") {
    if (perms.payout && !perms.isSubmitter) modes.push("payout");
    if (perms.approve && !perms.isSubmitter) modes.push("adjust", "reverse");
  }
  if (status === "PAID" && perms.approve && !perms.isSubmitter) modes.push("reverse");

  const hint =
    status === "SUBMITTED" && perms.isSubmitter
      ? "You submitted this claim, so a different approver must review it."
      : modes.length === 0
        ? "No actions are available to you for this claim."
        : null;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!mode) return;
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    let url = `/api/admin/commission-claims/${claimId}`;
    let method: "PATCH" | "POST" = "PATCH";
    let body: Record<string, unknown>;
    if (mode === "submit") body = { action: "submit" };
    else if (mode === "trigger_met") body = { action: "trigger_met", milestone: text("milestone") || undefined, note: text("note") || undefined };
    else if (mode === "approve") body = { action: "approve", note: text("note") || undefined };
    else if (mode === "reject" || mode === "reverse") body = { action: mode, reason: text("reason") };
    else if (mode === "invoice") body = { action: "invoice", number: text("number") };
    else if (mode === "adjust") {
      const paise = toPaise(text("amount"));
      if (paise === null) return setErrors({ deltaPaise: "Enter a non-zero amount in rupees (negative to reduce)" });
      body = { action: "adjust", deltaPaise: paise, note: text("note") };
    } else {
      const paise = toPaise(text("amount"));
      const paidAt = text("paidAt");
      if (paise === null || paise < 0) return setErrors({ amountPaise: "Enter the amount paid in rupees" });
      if (!paidAt) return setErrors({ paidAt: "Enter the payment date" });
      url = "/api/admin/payouts";
      method = "POST";
      body = { claimId, amountPaise: paise, reference: text("reference"), paidAt: `${paidAt}:00+05:30` };
    }
    setBusy(true);
    setMsg(null);
    setErrors({});
    const res = await callApi(url, method, body);
    setBusy(false);
    if (!res.ok) {
      setErrors(res.error.fields ?? {});
      return setMsg({ tone: "danger", text: res.error.message });
    }
    setMode(null);
    setMsg({ tone: "success", text: `${TITLE[mode]}: done.` });
    router.refresh();
  }

  return (
    <div className="space-y-3">
      {hint && <p className="text-sm text-muted">{hint}</p>}
      <div className="flex flex-wrap gap-2">
        {modes.map((m) => (
          <Button key={m} type="button" size="sm" variant={m === "reject" || m === "reverse" ? "outline" : "primary"} aria-expanded={mode === m} disabled={busy} onClick={() => { setMode(mode === m ? null : m); setMsg(null); setErrors({}); }}>
            {TITLE[m]}
          </Button>
        ))}
      </div>
      {mode && (
        <form onSubmit={onSubmit} noValidate aria-label={TITLE[mode]} className="space-y-3 border border-border-strong bg-surface-2 p-4">
          {mode === "submit" && <p className="text-sm">Send this claim to finance for approval.</p>}
          {mode === "trigger_met" && (
            <>
              {milestones.length > 0 && (
                <div className="space-y-1.5">
                  <label htmlFor="trigger-milestone" className="text-sm font-medium">Milestone reached</label>
                  <select id="trigger-milestone" name="milestone" className="min-h-11 w-full border border-border-strong bg-surface px-3 text-[15px]" defaultValue={milestones[0]}>
                    {milestones.map((m) => <option key={m}>{m}</option>)}
                  </select>
                </div>
              )}
              <TextArea name="note" label="Note (optional)" maxLength={500} />
            </>
          )}
          {mode === "approve" && <TextArea name="note" label="Approval note (optional)" maxLength={500} />}
          {(mode === "reject" || mode === "reverse") && <TextArea name="reason" label="Reason (required)" required maxLength={500} error={errors.reason} />}
          {mode === "invoice" && <Field name="number" label="Invoice number" required maxLength={60} error={errors.number} />}
          {mode === "adjust" && (
            <>
              <Field name="amount" inputMode="decimal" label="Adjustment in rupees (negative reduces the claim)" required error={errors.deltaPaise} />
              <TextArea name="note" label="Reason (required)" required maxLength={500} error={errors.note} />
            </>
          )}
          {mode === "payout" && (
            <>
              <p className="text-sm text-muted">This records a payment made outside the platform. The platform moves no money.</p>
              <Field name="amount" inputMode="decimal" label="Amount paid in rupees" required defaultValue={(outstandingPaise / 100).toFixed(2)} error={errors.amountPaise} />
              <Field name="reference" label="Bank or transaction reference" required maxLength={120} error={errors.reference} />
              <Field name="paidAt" type="datetime-local" label="Paid on (IST)" required max={nowIstInput()} error={errors.paidAt} />
            </>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} variant={mode === "reject" || mode === "reverse" ? "danger" : "primary"}>{busy ? "Saving…" : TITLE[mode]}</Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setMode(null)}>Close</Button>
          </div>
        </form>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </div>
  );
}

export function PartnerSubmitClaim({ claimId, blocked }: { claimId: string; blocked: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  return (
    <div className="space-y-2">
      {blocked && <p className="text-sm text-muted">{blocked}</p>}
      <Button
        type="button"
        disabled={busy || !!blocked}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          const res = await callApi(`/api/partner/commissions/${claimId}`, "PATCH");
          setBusy(false);
          if (!res.ok) return setMsg({ tone: "danger", text: res.error.message });
          setMsg({ tone: "success", text: "Claim submitted for approval." });
          router.refresh();
        }}
      >
        {busy ? "Submitting…" : "Submit claim for approval"}
      </Button>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </div>
  );
}
