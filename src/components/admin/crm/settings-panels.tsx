"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import { formatDateTimeIST } from "@/lib/format";
import { FormMessage, Labeled, inputClass, type Feedback } from "./shared";

export type SettingsValues = { lockDays: number; slaHours: number; kycRequired: boolean };

export function SettingsForm({ initial }: { initial: SettingsValues }) {
  const router = useRouter();
  const [lockDays, setLockDays] = useState(String(initial.lockDays));
  const [slaHours, setSlaHours] = useState(String(initial.slaHours));
  const [kyc, setKyc] = useState(initial.kycRequired);
  const [confirmKyc, setConfirmKyc] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const disablingKyc = initial.kycRequired && !kyc;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    setFields({});
    const res = await callApi("/api/admin/settings", "PATCH", {
      "lead.lockDays": Number(lockDays),
      "lead.slaHours": Number(slaHours),
      "partner.kycRequired": kyc,
      ...(!kyc ? { confirmKycDisable: confirmKyc } : {}),
    });
    setBusy(false);
    if (res.ok) {
      setFeedback({ tone: "success", text: (res.data as { changed: string[] }).changed.length ? "Settings saved and recorded in the audit log." : "Nothing changed." });
      setConfirmKyc(false);
      router.refresh();
    } else {
      setFields(res.error.fields ?? {});
      setFeedback({ tone: "danger", text: res.error.message });
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <Labeled label="Lead ownership window (days)" error={fields["lead.lockDays"]} hint="How long a partner owns a lead they registered. Applies to new leads and new transfers; existing windows are unchanged.">
        <input type="number" min={1} max={730} value={lockDays} onChange={(e) => setLockDays(e.target.value)} required className={`${inputClass} max-w-40`} />
      </Labeled>
      <Labeled label="First-contact SLA (hours)" error={fields["lead.slaHours"]} hint="A new lead with no contact after this long notifies its assignee, or the sales leads if it is unassigned.">
        <input type="number" min={1} max={720} value={slaHours} onChange={(e) => setSlaHours(e.target.value)} required className={`${inputClass} max-w-40`} />
      </Labeled>
      <div className="space-y-2">
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" checked={kyc} onChange={(e) => setKyc(e.target.checked)} className="mt-0.5 size-4" />
          <span>
            <span className="font-medium">Require verified KYC before partner approval</span>
            <span className="block text-xs text-muted">Verification needs a clean malware scan, so with no scanner connected no partner can be approved while this is on.</span>
          </span>
        </label>
        {disablingKyc && (
          <div className="space-y-2 border border-warning/50 bg-[#fbf0d9] p-3 text-sm text-warning" role="alert">
            <p>Turning this off lets partners be approved without a verified identity document. Do this only as a stop-gap and review documents by another process.</p>
            <label className="flex items-start gap-3">
              <input type="checkbox" checked={confirmKyc} onChange={(e) => setConfirmKyc(e.target.checked)} className="mt-0.5 size-4" />
              <span>I understand and accept this.</span>
            </label>
            {fields["partner.kycRequired"] && <p className="text-danger">{fields["partner.kycRequired"]}</p>}
          </div>
        )}
      </div>
      <FormMessage feedback={feedback} />
      <Button type="submit" disabled={busy || (disablingKyc && !confirmKyc)}>{busy ? "Saving…" : "Save settings"}</Button>
    </form>
  );
}

export type JobStats = {
  counts: Record<"PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED" | "DEAD", number>;
  unhandledPending: number;
  oldestDueAt: string | null;
  recent: { id: string; type: string; status: string; attempts: number; lastError: string | null; nextRunAt: string }[];
};

export function JobsPanel({ stats }: { stats: JobStats }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  async function run() {
    setBusy("run");
    setFeedback(null);
    const res = await callApi<{ enqueued: number; claimed: number; succeeded: number; failed: number; dead: number }>("/api/admin/settings/jobs", "POST", { action: "run" });
    setBusy(null);
    if (res.ok) {
      const d = res.data;
      setFeedback({ tone: d.failed + d.dead > 0 ? "danger" : "success", text: `Queued ${d.enqueued} scheduled job${d.enqueued === 1 ? "" : "s"}; ran ${d.claimed}: ${d.succeeded} succeeded, ${d.failed} will retry, ${d.dead} dead.` });
      router.refresh();
    } else setFeedback({ tone: "danger", text: res.error.message });
  }

  async function retry(id: string) {
    setBusy(id);
    setFeedback(null);
    const res = await callApi("/api/admin/settings/jobs", "POST", { action: "retry", id });
    setBusy(null);
    if (res.ok) router.refresh();
    else setFeedback({ tone: "danger", text: res.error.message });
  }

  const cell = (label: string, value: number, tone?: "danger" | "warning") => (
    <div className="border border-border p-3">
      <dt className="text-xs uppercase tracking-wider text-muted">{label}</dt>
      <dd className={`mt-1 text-2xl tabular-nums ${tone === "danger" && value > 0 ? "text-danger" : tone === "warning" && value > 0 ? "text-warning" : ""}`}>{value}</dd>
    </div>
  );

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {cell("Pending", stats.counts.PENDING)}
        {cell("Running", stats.counts.RUNNING)}
        {cell("Failed (retrying)", stats.counts.FAILED, "warning")}
        {cell("Dead", stats.counts.DEAD, "danger")}
        {cell("Succeeded", stats.counts.SUCCEEDED)}
      </dl>
      {stats.unhandledPending > 0 && <p className="text-xs text-muted">{stats.unhandledPending} pending event{stats.unhandledPending === 1 ? " has" : "s have"} no handler yet; they are kept until one is registered, then expire after 14 days.</p>}
      <p className="text-xs text-muted">{stats.oldestDueAt ? `Oldest due work: ${formatDateTimeIST(stats.oldestDueAt)}.` : "Nothing is waiting to run."}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={run} disabled={!!busy}>{busy === "run" ? "Running…" : "Run now"}</Button>
        <span className="text-xs text-muted">Runs the same work as the scheduled tick. Safe to repeat.</span>
      </div>
      <FormMessage feedback={feedback} />
      {stats.recent.length > 0 && (
        <div className="overflow-x-auto border border-border">
          <table className="w-full min-w-[560px] text-left text-sm">
            <caption className="sr-only">Failed and dead jobs</caption>
            <thead><tr className="bg-surface-2 text-xs uppercase tracking-wider text-muted"><th scope="col" className="px-3 py-2">Job</th><th scope="col" className="px-3 py-2">State</th><th scope="col" className="px-3 py-2">Attempts</th><th scope="col" className="px-3 py-2">Last error</th><th scope="col" className="px-3 py-2"><span className="sr-only">Retry</span></th></tr></thead>
            <tbody>
              {stats.recent.map((j) => (
                <tr key={j.id} className="border-t border-border align-top">
                  <td className="px-3 py-2"><code className="text-xs">{j.type}</code></td>
                  <td className="px-3 py-2"><Badge tone={j.status === "DEAD" ? "danger" : "warning"}>{j.status.toLowerCase()}</Badge></td>
                  <td className="px-3 py-2 tabular-nums">{j.attempts}</td>
                  <td className="max-w-xs break-words px-3 py-2 text-xs text-muted">{j.lastError ?? "—"}</td>
                  <td className="px-3 py-2"><Button size="sm" variant="outline" onClick={() => retry(j.id)} disabled={!!busy}>Retry</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
