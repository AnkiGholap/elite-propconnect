"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField, TextArea } from "@/components/ui/field";
import { Badge, Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import { formatPaise } from "@/lib/format";

type Option = { id: string; name: string };
type Unit = { id: string; code: string; status: string; pricePaise: number | null; tower: string | null; floor: number | null; configuration: string | null; unconfirmed: boolean };
type UnitsResponse = { staleHours: number; units: Unit[] };

const unitLabel = (u: Unit) =>
  [u.code, u.tower, u.floor !== null ? `Floor ${u.floor}` : null, u.configuration, u.pricePaise !== null ? formatPaise(u.pricePaise) : null].filter(Boolean).join(" · ");

export function NewBookingForm({ base, leads, projects, redirectBase }: { base: "/api/admin" | "/api/partner"; leads: Option[]; projects: Option[]; redirectBase: string }) {
  const router = useRouter();
  const [units, setUnits] = useState<UnitsResponse | null>(null);
  const [loadingUnits, setLoadingUnits] = useState(false);
  const [unitsError, setUnitsError] = useState<string | null>(null);
  const [unitId, setUnitId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  async function loadUnits(projectId: string) {
    setUnits(null);
    setUnitId("");
    setUnitsError(null);
    if (!projectId) return;
    setLoadingUnits(true);
    const res = await callApi<UnitsResponse>(`${base}/bookings/units?projectId=${encodeURIComponent(projectId)}`, "GET");
    setLoadingUnits(false);
    if (!res.ok) return setUnitsError(res.error.message);
    setUnits(res.data);
  }

  const selected = units?.units.find((u) => u.id === unitId) ?? null;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const price = String(f.get("price") ?? "").trim();
    let agreedPricePaise: number | undefined;
    if (price) {
      const rupees = Number(price.replace(/,/g, ""));
      if (!Number.isFinite(rupees) || rupees <= 0 || Math.round(rupees * 100) > Number.MAX_SAFE_INTEGER) return setFields({ agreedPricePaise: "Enter the agreed price in rupees" });
      agreedPricePaise = Math.round(rupees * 100);
    }
    setBusy(true);
    setError(null);
    setFields({});
    const res = await callApi<{ id: string }>(`${base}/bookings`, "POST", {
      leadId: f.get("leadId"),
      unitId,
      agreedPricePaise,
      note: String(f.get("note") ?? "").trim() || undefined,
    });
    setBusy(false);
    if (!res.ok) {
      setFields(res.error.fields ?? {});
      setError(res.error.message);
      if (res.error.status === 409 && f.get("projectId")) void loadUnits(String(f.get("projectId")));
      return;
    }
    router.push(`${redirectBase}/${res.data.id}`);
    router.refresh();
  }

  if (leads.length === 0) return <Notice tone="warning">There are no eligible leads. A lead must be active, and for partners its ownership must not have lapsed.</Notice>;
  if (projects.length === 0) return <Notice tone="warning">No published projects are available yet.</Notice>;

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-xl space-y-4">
      <SelectField name="leadId" label="Lead" required defaultValue="" error={fields.leadId}>
        <option value="" disabled>Select a lead</option>
        {leads.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </SelectField>
      <SelectField name="projectId" label="Project" required defaultValue="" onChange={(e) => void loadUnits(e.target.value)}>
        <option value="" disabled>Select a project</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </SelectField>

      {loadingUnits && <p role="status" className="text-sm text-muted">Loading units…</p>}
      {unitsError && <Notice tone="danger">{unitsError}</Notice>}
      {units && units.units.length === 0 && <Notice tone="info">This project has no units loaded yet. Ask the sales team to add inventory.</Notice>}
      {units && units.units.length > 0 && (
        <SelectField name="unitId" label="Unit" required value={unitId} onChange={(e) => setUnitId(e.target.value)} error={fields.unitId}>
          <option value="" disabled>Select a unit</option>
          {units.units.map((u) => (
            <option key={u.id} value={u.id} disabled={u.status !== "AVAILABLE"}>
              {unitLabel(u)} ({u.status === "AVAILABLE" ? (u.unconfirmed ? "availability unconfirmed" : "available") : u.status.toLowerCase()})
            </option>
          ))}
        </SelectField>
      )}
      {selected?.unconfirmed && units && (
        <Notice tone="warning">
          Availability unconfirmed: this unit&rsquo;s status was last updated more than {units.staleHours} hours ago. You can still request a hold, but the sales team will verify it with the builder.
        </Notice>
      )}
      {selected && (
        <p className="text-sm">
          <Badge tone={selected.unconfirmed ? "warning" : "success"}>{selected.unconfirmed ? "Availability unconfirmed" : "Available"}</Badge>
          <span className="ml-2 text-muted">List price {selected.pricePaise !== null ? formatPaise(selected.pricePaise) : "on request"}</span>
        </p>
      )}

      <Field name="price" inputMode="decimal" label="Agreed price in rupees (optional)" hint="Leave blank to use the unit's list price." error={fields.agreedPricePaise} />
      <TextArea name="note" label="Note (optional)" maxLength={500} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Button type="submit" disabled={busy || !unitId}>{busy ? "Requesting…" : "Request hold"}</Button>
    </form>
  );
}
