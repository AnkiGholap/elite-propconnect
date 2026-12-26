"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import type { getCampaign } from "@/server/services/marketing-campaigns";
import { ConfirmDialog, rupees } from "./ui";

type Campaign = Awaited<ReturnType<typeof getCampaign>>;
type Dlg = "activate" | "return" | "end" | null;

export function CampaignActions({ campaign, provider }: { campaign: Campaign; provider: { status: string; reason: string | null } }) {
  const router = useRouter();
  const a = campaign.actions;
  const [busy, setBusy] = useState(false);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [ack, setAck] = useState(false);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});

  async function run(action: string, body: unknown, done: string) {
    setBusy(true);
    setMsg(null);
    setFieldErr({});
    const r = await callApi(`/api/marketing/campaigns/${campaign.id}/${action}`, "POST", body);
    setBusy(false);
    if (!r.ok) {
      setFieldErr(r.error.fields ?? {});
      setMsg({ tone: "danger", text: r.error.message });
      return;
    }
    setMsg({ tone: "success", text: done });
    setDlg(null);
    setAck(false);
    setReason("");
    router.refresh();
  }

  const providerOk = provider.status === "CONNECTED";
  const activateBlocked = !a.canActivate ? a.activateBlockedReason : !providerOk ? `The provider is ${provider.status.toLowerCase().replaceAll("_", " ")}. ${provider.reason ?? ""}`.trim() : null;
  const resume = campaign.status === "PAUSED";
  const showActivate = campaign.status === "APPROVED" || campaign.status === "PAUSED";

  return (
    <div className="space-y-3">
      <div aria-live="polite">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</div>
      <div className="flex flex-wrap items-start gap-2">
        {a.canSubmit && <Button disabled={busy} onClick={() => run("submit", undefined, "Submitted for review.")}>Submit for review</Button>}
        {campaign.status === "IN_REVIEW" && (
          <>
            <Button disabled={busy || !a.canApprove} onClick={() => run("approve", undefined, "Approved.")}>Approve</Button>
            <Button variant="outline" disabled={busy || !a.canReturn} onClick={() => setDlg("return")}>Return to draft</Button>
          </>
        )}
        {a.canCreateProviderDraft && <Button disabled={busy || !providerOk} onClick={() => run("provider-draft", undefined, "Paused draft created on the provider. Nothing is running.")}>Create paused draft on provider</Button>}
        {showActivate && (
          <Button variant="danger" disabled={busy || activateBlocked !== null} onClick={() => setDlg("activate")} aria-describedby="activate-why">
            {resume ? "Resume delivery…" : "Activate…"}
          </Button>
        )}
        {a.canPause && <Button variant="outline" disabled={busy} onClick={() => run("pause", undefined, "Paused on the provider.")}>Pause</Button>}
        {a.canEnd && <Button variant="outline" disabled={busy} onClick={() => setDlg("end")}>End campaign</Button>}
        {a.canSync && <Button variant="ghost" disabled={busy || !providerOk} onClick={() => run("sync", undefined, "Metrics synced from the provider.")}>Sync metrics</Button>}
      </div>
      {a.approveBlockedReason && <p className="text-sm text-muted">{a.approveBlockedReason}</p>}
      {a.canCreateProviderDraft && !providerOk && <p className="text-sm text-muted">Creating the provider draft is disabled: {provider.reason ?? `the provider is ${provider.status}.`}</p>}
      {showActivate && activateBlocked && <p id="activate-why" className="text-sm text-muted">Activation is disabled: {activateBlocked}</p>}
      {Object.entries(fieldErr).map(([k, v]) => <p key={k} role="alert" className="text-xs text-danger">{v}</p>)}

      <ConfirmDialog
        open={dlg === "activate"}
        title={resume ? "Resume delivery and spend?" : "Start real advertising spend?"}
        confirmLabel={resume ? "Resume delivery" : "Activate campaign"}
        danger
        busy={busy}
        confirmDisabled={!ack}
        onClose={() => { setDlg(null); setAck(false); }}
        onConfirm={() => run("activate", { confirm: true }, resume ? "Delivery resumed." : "Campaign activated.")}
      >
        <p className="text-sm">
          This starts delivery on {campaign.platform === "META" ? "Meta" : "Google Ads"}. It can spend up to <strong>{rupees(campaign.dailyBudgetPaise)} per day</strong>, capped at <strong>{rupees(campaign.spendCapPaise)} in total</strong>. The money is charged by the provider.
        </p>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1 size-4" />
          <span>I understand this starts real spend and I am authorised to approve it.</span>
        </label>
      </ConfirmDialog>

      <ConfirmDialog open={dlg === "end"} title="End this campaign?" confirmLabel="End campaign" danger busy={busy} onClose={() => setDlg(null)} onConfirm={() => run("end", undefined, "Campaign ended.")}>
        <p className="text-sm">Delivery is stopped on the provider and the campaign cannot be started again.</p>
      </ConfirmDialog>

      <ConfirmDialog open={dlg === "return"} title="Return to draft" confirmLabel="Return to draft" busy={busy} confirmDisabled={reason.trim().length < 3} onClose={() => setDlg(null)} onConfirm={() => run("return", { reason }, "Returned to draft.")}>
        <TextArea label="What needs to change?" value={reason} onChange={(e) => setReason(e.target.value)} error={fieldErr.reason} />
      </ConfirmDialog>
    </div>
  );
}
