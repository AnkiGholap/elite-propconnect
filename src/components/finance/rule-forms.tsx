"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import { TRIGGERS, TRIGGER_LABEL } from "@/features/commissions/schema";

type Fields = Record<string, string>;

/** Parses "Plinth:40, Slab:60" (name:percent) into milestone shares in basis points. */
function parseMilestones(raw: string): { name: string; shareBps: number }[] | null {
  const items = raw.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
  if (items.length === 0) return null;
  const out: { name: string; shareBps: number }[] = [];
  for (const item of items) {
    const m = /^(.+?)\s*[:=]\s*(\d+(?:\.\d{1,2})?)\s*%?$/.exec(item);
    if (!m) return null;
    out.push({ name: m[1]!.trim(), shareBps: Math.round(Number(m[2]) * 100) });
  }
  return out;
}

function RuleFields({ errors }: { errors: Fields }) {
  const [trigger, setTrigger] = useState("BOOKING");
  return (
    <>
      <Field name="rate" inputMode="decimal" label="Rate (% of agreed price)" required hint="For example 2 or 1.75. Stored in basis points." error={errors.rateBps} />
      <SelectField name="trigger" label="Commission trigger" value={trigger} onChange={(e) => setTrigger(e.target.value)} error={errors.trigger}>
        {TRIGGERS.map((t) => <option key={t} value={t}>{TRIGGER_LABEL[t]}</option>)}
      </SelectField>
      {trigger === "MILESTONE" && <TextArea name="milestones" label="Milestones and shares" hint="One per line or comma separated, as name:percent. Shares must total 100. Example: Plinth:40, Slab:60" error={errors.milestones} />}
    </>
  );
}

function readRule(f: FormData): { body: Record<string, unknown> } | { error: Fields } {
  const rate = Number(String(f.get("rate") ?? "").replace(/,/g, ""));
  const rateBps = Math.round(rate * 100);
  if (!Number.isFinite(rate) || rateBps < 1 || rateBps > 5000) return { error: { rateBps: "Enter a rate between 0.01 and 50" } };
  const trigger = String(f.get("trigger"));
  const body: Record<string, unknown> = { rateBps, trigger };
  if (trigger === "MILESTONE") {
    const ms = parseMilestones(String(f.get("milestones") ?? ""));
    if (!ms) return { error: { milestones: "Use name:percent, for example Plinth:40, Slab:60" } };
    body.milestones = ms;
  }
  return { body };
}

export function CreateRuleForm({ projects }: { projects: { id: string; name: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Fields>({});
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const parsed = readRule(f);
    if ("error" in parsed) return setErrors(parsed.error);
    setBusy(true);
    setErrors({});
    setMsg(null);
    const res = await callApi("/api/admin/commission-rules", "POST", { projectId: f.get("projectId"), name: String(f.get("name") ?? "").trim(), ...parsed.body });
    setBusy(false);
    if (!res.ok) {
      setErrors(res.error.fields ?? {});
      return setMsg({ tone: "danger", text: res.error.message });
    }
    form.reset();
    setMsg({ tone: "success", text: "Rule created as disabled. A second approver must approve it before it can be enabled." });
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-xl space-y-4">
      <SelectField name="projectId" label="Project" required defaultValue="" error={errors.projectId}>
        <option value="" disabled>Select a project</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </SelectField>
      <Field name="name" label="Rule name" required minLength={3} maxLength={120} error={errors.name} />
      <RuleFields errors={errors} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create rule (disabled)"}</Button>
    </form>
  );
}

type RuleActionProps = {
  ruleId: string;
  enabled: boolean;
  hasApproved: boolean;
  pendingVersions: { id: string; number: number; mine: boolean }[];
};

export function RuleActions({ ruleId, enabled, hasApproved, pendingVersions }: RuleActionProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [errors, setErrors] = useState<Fields>({});
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  async function act(body: Record<string, unknown>, done: string) {
    setBusy(true);
    setMsg(null);
    setErrors({});
    const res = await callApi(`/api/admin/commission-rules/${ruleId}`, "PATCH", body);
    setBusy(false);
    if (!res.ok) {
      setErrors(res.error.fields ?? {});
      setMsg({ tone: "danger", text: res.error.message });
      return false;
    }
    setMsg({ tone: "success", text: done });
    router.refresh();
    return true;
  }

  async function onAdd(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = readRule(new FormData(e.currentTarget));
    if ("error" in parsed) return setErrors(parsed.error);
    if (await act({ action: "add_version", ...parsed.body }, "New version added and awaiting approval.")) setAdding(false);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {pendingVersions.map((v) => (
          <span key={v.id} className="inline-flex flex-col">
            <Button type="button" size="sm" disabled={busy || v.mine} onClick={() => act({ action: "approve_version", versionId: v.id }, `Version ${v.number} approved.`)}>
              Approve version {v.number}
            </Button>
            {v.mine && <span className="mt-1 max-w-48 text-xs text-muted">You created this version; another approver is needed.</span>}
          </span>
        ))}
        {enabled ? (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => act({ action: "disable" }, "Rule disabled. No new claims will be drafted.")}>Disable rule</Button>
        ) : (
          <span className="inline-flex flex-col">
            <Button type="button" size="sm" disabled={busy || !hasApproved} onClick={() => act({ action: "enable" }, "Rule enabled.")}>Enable rule</Button>
            {!hasApproved && <span className="mt-1 max-w-48 text-xs text-muted">Needs an approved version first.</span>}
          </span>
        )}
        <Button type="button" size="sm" variant="outline" aria-expanded={adding} disabled={busy} onClick={() => setAdding(!adding)}>New version</Button>
      </div>
      {adding && (
        <form onSubmit={onAdd} noValidate aria-label="New rule version" className="max-w-md space-y-3 border border-border-strong bg-surface-2 p-4">
          <p className="text-sm text-muted">Versions are immutable. Existing claims keep the version they were calculated with.</p>
          <RuleFields errors={errors} />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Add version"}</Button>
            <Button type="button" variant="ghost" onClick={() => setAdding(false)}>Close</Button>
          </div>
        </form>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </div>
  );
}
