"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { callApi } from "@/components/admin/api";
import { TableShell, Td, Th } from "@/components/admin/page";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Badge, EmptyState, Notice } from "@/components/ui/status";
import type { RedirectRule, RuleIssue } from "@/features/seo/redirects";

export function RedirectsManager({ rules, issues }: { rules: RedirectRule[]; issues: RuleIssue[] }) {
  const router = useRouter();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("301");
  const [note, setNote] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setFields({});
    const res = await callApi("/api/admin/seo/redirects", "POST", { from, to, status: Number(status), note: note || undefined, enabled: true });
    setBusy(false);
    if (!res.ok) {
      setFields(res.error.fields ?? {});
      setMsg({ tone: "danger", text: res.error.message });
      return;
    }
    setFrom("");
    setTo("");
    setNote("");
    setMsg({ tone: "success", text: "Redirect added." });
    router.refresh();
  }

  async function toggle(r: RedirectRule) {
    setBusy(true);
    const res = await callApi(`/api/admin/seo/redirects/${r.id}`, "PATCH", { from: r.from, to: r.to, status: r.status, note: r.note, enabled: !r.enabled });
    setBusy(false);
    if (!res.ok) setMsg({ tone: "danger", text: res.error.message });
    else router.refresh();
  }

  async function remove(r: RedirectRule) {
    if (!window.confirm(`Delete the redirect from ${r.from}?`)) return;
    setBusy(true);
    const res = await callApi(`/api/admin/seo/redirects/${r.id}`, "DELETE");
    setBusy(false);
    if (!res.ok) setMsg({ tone: "danger", text: res.error.message });
    else router.refresh();
  }

  return (
    <div className="space-y-6">
      <form onSubmit={add} className="grid gap-4 border border-border bg-surface p-5 sm:grid-cols-2" noValidate>
        <Field label="From path" required value={from} onChange={(e) => setFrom(e.target.value)} placeholder="/old-page" error={fields.from} />
        <Field label="To" required value={to} onChange={(e) => setTo(e.target.value)} placeholder="/new-page" error={fields.to} hint="A path on this site. External sites are not allowed." />
        <SelectField label="Type" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="301">301 Permanent</option>
          <option value="308">308 Permanent (keeps method)</option>
          <option value="302">302 Temporary</option>
          <option value="307">307 Temporary (keeps method)</option>
        </SelectField>
        <Field label="Note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        <div className="space-y-3 sm:col-span-2">
          <div aria-live="polite">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</div>
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Add redirect"}</Button>
        </div>
      </form>

      {issues.length > 0 && (
        <div className="space-y-2" aria-label="Redirect problems">
          {issues.map((i, n) => (
            <Notice key={n} tone={i.severity === "error" ? "danger" : "warning"}>{i.message}</Notice>
          ))}
        </div>
      )}

      {rules.length === 0 ? (
        <EmptyState title="No redirects yet" body="Renamed project slugs redirect automatically. Add manual redirects for other moved pages." />
      ) : (
        <TableShell caption="Redirect rules">
          <thead>
            <tr><Th>From</Th><Th>To</Th><Th>Type</Th><Th>State</Th><Th><span className="sr-only">Actions</span></Th></tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.id}>
                <Td className="break-all font-mono text-xs">{r.from}{r.note && <span className="block font-sans text-muted">{r.note}</span>}</Td>
                <Td className="break-all font-mono text-xs">{r.to}</Td>
                <Td>{r.status}</Td>
                <Td>{r.enabled ? <Badge tone="success">Active</Badge> : <Badge>Paused</Badge>}</Td>
                <Td>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => toggle(r)}>{r.enabled ? "Pause" : "Enable"}</Button>
                    <Button size="sm" variant="danger" disabled={busy} onClick={() => remove(r)} aria-label={`Delete redirect from ${r.from}`}>Delete</Button>
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
    </div>
  );
}
