"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import { istInputToIso, nowIstInput } from "@/features/visits/time";

type Option = { id: string; name: string };

export function VisitRequestForm({ base, leads, projects, defaultLeadId, redirectTo }: { base: "/api/admin" | "/api/partner"; leads: Option[]; projects: Option[]; defaultLeadId?: string; redirectTo: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const when = String(f.get("when") ?? "");
    const iso = when ? istInputToIso(when) : undefined;
    if (when && !iso) return setFields({ scheduledAt: "Enter a valid date and time" });
    setBusy(true);
    setError(null);
    setFields({});
    const res = await callApi(`${base}/visits`, "POST", {
      leadId: f.get("leadId"),
      projectId: f.get("projectId"),
      ...(iso ? { scheduledAt: iso } : {}),
      note: String(f.get("note") ?? "").trim() || undefined,
    });
    setBusy(false);
    if (!res.ok) {
      setFields(res.error.fields ?? {});
      return setError(res.error.message);
    }
    router.push(redirectTo);
    router.refresh();
  }

  if (leads.length === 0) return <Notice tone="warning">There are no eligible leads. Register a lead first; lost leads and leads whose ownership has lapsed cannot be booked for a visit.</Notice>;
  if (projects.length === 0) return <Notice tone="warning">No published projects are available for visits yet.</Notice>;

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-xl space-y-4">
      <SelectField name="leadId" label="Lead" required defaultValue={defaultLeadId ?? ""} error={fields.leadId}>
        <option value="" disabled>Select a lead</option>
        {leads.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </SelectField>
      <SelectField name="projectId" label="Project" required defaultValue="" error={fields.projectId}>
        <option value="" disabled>Select a project</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </SelectField>
      <Field name="when" type="datetime-local" label="Preferred date and time, IST (optional)" min={nowIstInput()} error={fields.scheduledAt} hint="The sales team confirms the final slot." />
      <TextArea name="note" label="Note for the sales team (optional)" maxLength={500} />
      <p className="text-xs text-muted">Visits record only the schedule and outcome. No location is tracked.</p>
      {error && <Notice tone="danger">{error}</Notice>}
      <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Request visit"}</Button>
    </form>
  );
}
