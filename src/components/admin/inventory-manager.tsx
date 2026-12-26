"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Badge, Notice } from "@/components/ui/status";
import { formatPaise } from "@/lib/format";
import { UNIT_STATUSES } from "@/features/inventory/csv";
import type { ImportReport } from "@/server/services/inventory";
import { callApi } from "./api";
import { TableShell, Td, Th } from "./page";

export type UnitRow = { id: string; code: string; status: (typeof UNIT_STATUSES)[number]; version: number; pricePaise: number | null; tower: string | null; floor: number | null; configuration: string | null; towerId: string | null; floorId: string | null; configurationId: string | null };
export type TowerRow = { id: string; name: string; unitCount: number; floors: { id: string; number: number }[] };
type Cfg = { id: string; label: string };

const TONE = { AVAILABLE: "success", HOLD: "warning", BOOKED: "info", UNAVAILABLE: "neutral" } as const;
const nice = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

export function InventoryManager({ projectId, units, towers, configurations, canWrite, readOnly }: { projectId: string; units: UnitRow[]; towers: TowerRow[]; configurations: Cfg[]; canWrite: boolean; readOnly: boolean }) {
  const router = useRouter();
  const editable = canWrite && !readOnly;
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [changing, setChanging] = useState<{ unit: UnitRow; status: UnitRow["status"]; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function call(url: string, method: "POST" | "PATCH" | "DELETE", body?: unknown, ok = "Saved.") {
    setBusy(true);
    setMessage(null);
    const res = await callApi(url, method, body);
    setBusy(false);
    if (!res.ok) {
      setMessage({ tone: "danger", text: res.error.fields ? `${res.error.message}: ${Object.values(res.error.fields).join("; ")}` : res.error.message });
      if (res.error.status === 409) router.refresh();
      return false;
    }
    setMessage({ tone: "success", text: ok });
    router.refresh();
    return true;
  }

  async function confirmStatus() {
    if (!changing) return;
    const done = await call(`/api/admin/inventory/units/${changing.unit.id}/status`, "POST", { status: changing.status, expectedVersion: changing.unit.version, reason: changing.reason.trim() || null }, `${changing.unit.code} set to ${nice(changing.status)}.`);
    if (done) setChanging(null);
  }

  return (
    <div className="space-y-6">
      {message && <div aria-live="polite"><Notice tone={message.tone}>{message.text}</Notice></div>}

      {units.length === 0 ? (
        <p className="border border-dashed border-border-strong p-8 text-center text-muted">No units match. {editable ? "Add a unit below or import a CSV." : ""}</p>
      ) : (
        <TableShell caption="Units">
          <thead>
            <tr><Th>Unit</Th><Th>Tower</Th><Th>Floor</Th><Th>Configuration</Th><Th>Price</Th><Th>Status</Th>{editable && <Th>Change</Th>}</tr>
          </thead>
          <tbody>
            {units.map((u) => (
              <tr key={u.id}>
                <Td className="font-medium">{u.code}</Td>
                <Td>{u.tower ?? "—"}</Td>
                <Td className="tabular-nums">{u.floor ?? "—"}</Td>
                <Td>{u.configuration ?? "—"}</Td>
                <Td className="tabular-nums">{u.pricePaise === null ? "—" : formatPaise(u.pricePaise)}</Td>
                <Td><Badge tone={TONE[u.status]}>{nice(u.status)}</Badge></Td>
                {editable && (
                  <Td>
                    <label className="sr-only" htmlFor={`st-${u.id}`}>Set status of {u.code}</label>
                    <select
                      id={`st-${u.id}`}
                      className="min-h-11 rounded-[var(--radius)] border border-border-strong bg-surface px-2 text-sm"
                      value=""
                      onChange={(e) => e.target.value && setChanging({ unit: u, status: e.target.value as UnitRow["status"], reason: "" })}
                    >
                      <option value="">Change…</option>
                      {UNIT_STATUSES.filter((s) => s !== u.status).map((s) => <option key={s} value={s}>{nice(s)}</option>)}
                    </select>
                  </Td>
                )}
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}

      {changing && (
        <div role="group" aria-label="Confirm status change" className="space-y-3 border border-border-strong bg-surface-2 p-4">
          <p className="font-medium">Set {changing.unit.code} from {nice(changing.unit.status)} to {nice(changing.status)}</p>
          <Field label={changing.unit.status === "BOOKED" ? "Reason (required to release a booked unit)" : "Reason (optional)"} value={changing.reason} onChange={(e) => setChanging({ ...changing, reason: e.target.value })} maxLength={300} />
          <div className="flex gap-2">
            <Button type="button" onClick={confirmStatus} disabled={busy || (changing.unit.status === "BOOKED" && !changing.reason.trim())}>Confirm</Button>
            <Button type="button" variant="ghost" onClick={() => setChanging(null)} disabled={busy}>Cancel</Button>
          </div>
        </div>
      )}

      {editable && (
        <div className="grid gap-6 lg:grid-cols-2">
          <AddUnit projectId={projectId} towers={towers} configurations={configurations} call={call} busy={busy} />
          <Structure projectId={projectId} towers={towers} call={call} busy={busy} />
        </div>
      )}
      {editable && <CsvImport projectId={projectId} onApplied={() => router.refresh()} />}
    </div>
  );
}

type Call = (url: string, method: "POST" | "PATCH" | "DELETE", body?: unknown, ok?: string) => Promise<boolean>;

function AddUnit({ projectId, towers, configurations, call, busy }: { projectId: string; towers: TowerRow[]; configurations: Cfg[]; call: Call; busy: boolean }) {
  const [v, setV] = useState({ code: "", towerId: "", floorId: "", configurationId: "", price: "" });
  const floors = towers.find((t) => t.id === v.towerId)?.floors ?? [];
  const priceNum = v.price.trim() === "" ? null : Number(v.price.replace(/,/g, ""));
  const invalidPrice = priceNum !== null && (!Number.isFinite(priceNum) || priceNum < 0);
  return (
    <form
      className="space-y-4 border border-border bg-surface p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await call("/api/admin/inventory/units", "POST", {
          projectId,
          code: v.code,
          towerId: v.towerId || null,
          floorId: v.floorId || null,
          configurationId: v.configurationId || null,
          pricePaise: priceNum === null ? null : Math.round(priceNum * 100),
        }, `Unit ${v.code} added.`);
        if (ok) setV({ code: "", towerId: "", floorId: "", configurationId: "", price: "" });
      }}
    >
      <h2 className="text-2xl">Add unit</h2>
      <Field label="Unit code" required value={v.code} onChange={(e) => setV({ ...v, code: e.target.value })} maxLength={40} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Tower" value={v.towerId} onChange={(e) => setV({ ...v, towerId: e.target.value, floorId: "" })}>
          <option value="">None</option>
          {towers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </SelectField>
        <SelectField label="Floor" value={v.floorId} onChange={(e) => setV({ ...v, floorId: e.target.value })} disabled={!v.towerId}>
          <option value="">None</option>
          {floors.map((f) => <option key={f.id} value={f.id}>{f.number}</option>)}
        </SelectField>
        <SelectField label="Configuration" value={v.configurationId} onChange={(e) => setV({ ...v, configurationId: e.target.value })} hint={configurations.length === 0 ? "Configurations appear after the project is first published." : undefined}>
          <option value="">None</option>
          {configurations.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </SelectField>
        <Field label="Price (₹)" inputMode="decimal" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} error={invalidPrice ? "Enter an amount in rupees" : undefined} />
      </div>
      <Button type="submit" disabled={busy || !v.code.trim() || invalidPrice}>Add unit</Button>
    </form>
  );
}

function Structure({ projectId, towers, call, busy }: { projectId: string; towers: TowerRow[]; call: Call; busy: boolean }) {
  const [tower, setTower] = useState("");
  const [floor, setFloor] = useState({ towerId: "", number: "" });
  const floorNum = floor.number.trim() === "" ? NaN : Number(floor.number);
  return (
    <div className="space-y-5 border border-border bg-surface p-5">
      <h2 className="text-2xl">Towers and floors</h2>
      {towers.length === 0 ? <p className="text-sm text-muted">No towers yet.</p> : (
        <ul className="divide-y divide-border text-sm">
          {towers.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span><strong className="font-medium">{t.name}</strong> <span className="text-muted">· {t.floors.length} floor{t.floors.length === 1 ? "" : "s"} · {t.unitCount} unit{t.unitCount === 1 ? "" : "s"}</span></span>
              <Button type="button" variant="ghost" size="sm" disabled={busy || t.unitCount > 0} title={t.unitCount > 0 ? "Remove its units first" : undefined} onClick={() => call(`/api/admin/inventory/towers/${t.id}`, "DELETE", undefined, `Tower ${t.name} removed.`)} aria-label={`Remove tower ${t.name}`}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
      <form className="flex items-end gap-3" onSubmit={async (e) => { e.preventDefault(); if (await call("/api/admin/inventory/towers", "POST", { projectId, name: tower }, `Tower ${tower} added.`)) setTower(""); }}>
        <Field className="flex-1" label="New tower" value={tower} onChange={(e) => setTower(e.target.value)} maxLength={60} />
        <Button type="submit" variant="outline" disabled={busy || !tower.trim()}>Add</Button>
      </form>
      <form className="flex flex-wrap items-end gap-3" onSubmit={async (e) => { e.preventDefault(); if (await call("/api/admin/inventory/floors", "POST", { towerId: floor.towerId, number: floorNum }, "Floor added.")) setFloor({ ...floor, number: "" }); }}>
        <SelectField className="min-w-40 flex-1" label="Tower" value={floor.towerId} onChange={(e) => setFloor({ ...floor, towerId: e.target.value })}>
          <option value="">Select</option>
          {towers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </SelectField>
        <Field className="w-28" label="Floor no." inputMode="numeric" value={floor.number} onChange={(e) => setFloor({ ...floor, number: e.target.value })} />
        <Button type="submit" variant="outline" disabled={busy || !floor.towerId || !Number.isInteger(floorNum)}>Add floor</Button>
      </form>
    </div>
  );
}

function CsvImport({ projectId, onApplied }: { projectId: string; onApplied: () => void }) {
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(dryRun: boolean) {
    setBusy(true);
    setError(null);
    const res = await callApi<ImportReport>("/api/admin/inventory/import", "POST", { projectId, csv, dryRun });
    setBusy(false);
    if (!res.ok) return setError(res.error.message);
    setReport(res.data);
    if (res.data.applied) onApplied();
  }

  return (
    <section aria-labelledby="csv-h" className="space-y-4 border border-border bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="csv-h" className="text-2xl">CSV import and export</h2>
        <a href={`/api/admin/inventory/export?projectId=${encodeURIComponent(projectId)}`} className="min-h-9 text-sm underline underline-offset-2">Download current inventory (CSV)</a>
      </div>
      <p className="text-sm text-muted">Columns: <code>code</code> (required), <code>tower</code>, <code>floor</code>, <code>configuration</code>, <code>price_rupees</code>, <code>status</code>. Existing codes are updated; towers and floors are created if missing. Run a dry run first: nothing is saved if any row has an error.</p>
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex min-h-9 cursor-pointer items-center border border-border-strong px-3 text-sm hover:bg-surface-2">
          Choose CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              if (f.size > 1_000_000) return setError("File is larger than 1 MB.");
              setCsv(await f.text());
              setFileName(f.name);
              setReport(null);
              setError(null);
            }}
          />
        </label>
        <span className="text-sm text-muted">{fileName || "No file chosen"}</span>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="flex gap-2">
        <Button type="button" variant="outline" disabled={busy || !csv} onClick={() => run(true)}>Dry run</Button>
        <Button type="button" disabled={busy || !csv || !report || report.dryRun === false || report.summary.error > 0 || !!report.fatal} onClick={() => run(false)}>Apply import</Button>
      </div>
      {report && (
        <div aria-live="polite" className="space-y-3">
          {report.fatal ? <Notice tone="danger">{report.fatal}</Notice> : (
            <Notice tone={report.summary.error > 0 ? "danger" : report.applied ? "success" : "info"}>
              {report.applied ? "Import applied. " : report.dryRun ? "Dry run only, nothing saved. " : "Not applied. "}
              {report.summary.create} to create, {report.summary.update} to update, {report.summary.unchanged} unchanged, {report.summary.error} with errors
              {report.summary.newTowers + report.summary.newFloors > 0 && `; ${report.summary.newTowers} new tower(s), ${report.summary.newFloors} new floor(s)`}.
            </Notice>
          )}
          {report.rows.some((r) => r.errors.length > 0) && (
            <TableShell caption="Rows with errors">
              <thead><tr><Th>Row</Th><Th>Code</Th><Th>Problems</Th></tr></thead>
              <tbody>
                {report.rows.filter((r) => r.errors.length > 0).map((r) => (
                  <tr key={r.row}><Td className="tabular-nums">{r.row}</Td><Td>{r.code || "—"}</Td><Td className="text-danger">{r.errors.join("; ")}</Td></tr>
                ))}
              </tbody>
            </TableShell>
          )}
        </div>
      )}
    </section>
  );
}
