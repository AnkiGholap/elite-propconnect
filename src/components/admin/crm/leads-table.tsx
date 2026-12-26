"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Download, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Td, Th } from "@/components/admin/page";
import { callApi } from "@/components/admin/api";
import { formatDateIST } from "@/lib/format";
import { Drawer, FormMessage, Labeled, LeadStatusBadge, inputClass, sourceLabel, type Feedback } from "./shared";

export type LeadRow = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  status: string;
  source: string;
  score: number;
  assigneeName: string | null;
  partnerName: string | null;
  interests: number;
  createdAt: string;
};

type Executive = { id: string; name: string };
type ExportFilters = Record<string, string>;

export function LeadsTable({ rows, executives, canAssign, canExport, exportFilters, total }: { rows: LeadRow[]; executives: Executive[]; canAssign: boolean; canExport: boolean; exportFilters: ExportFilters; total: number }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [assignOpen, setAssignOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState(false);
  const [assignee, setAssignee] = useState("auto");
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | undefined>();

  const allSelected = rows.length > 0 && selected.size === rows.length;
  const ids = useMemo(() => [...selected], [selected]);
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function bulkAssign() {
    setBusy(true);
    setFeedback(null);
    const res = await callApi<{ assigned: number; failed: { id: string; message: string }[] }>("/api/admin/leads/bulk-assign", "POST", assignee === "auto" ? { ids, auto: true } : { ids, assigneeId: assignee });
    setBusy(false);
    if (!res.ok) return setFeedback({ tone: "danger", text: res.error.message });
    const { assigned, failed } = res.data;
    setFeedback(failed.length ? { tone: "danger", text: `${assigned} assigned, ${failed.length} failed: ${failed[0]!.message}` } : { tone: "success", text: `${assigned} lead${assigned === 1 ? "" : "s"} assigned.` });
    if (assigned > 0) {
      setSelected(new Set());
      setAssignOpen(false);
      router.refresh();
    }
  }

  async function exportCsv() {
    if (reason.trim().length < 10) return setReasonError("Describe why you need this export (at least 10 characters)");
    setReasonError(undefined);
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/leads/export", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ reason: reason.trim(), filters: exportFilters }) });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        setFeedback({ tone: "danger", text: body?.error?.message ?? "Export failed" });
        return;
      }
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      setFeedback({ tone: "success", text: `Exported ${res.headers.get("x-export-count") ?? ""} leads. This export was recorded in the audit log.` });
      setExportOpen(false);
      setReason("");
    } catch {
      setFeedback({ tone: "danger", text: "Network error. The export did not complete." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted" aria-live="polite">{selected.size > 0 ? `${selected.size} selected` : `${total} lead${total === 1 ? "" : "s"}`}</p>
        <div className="flex flex-wrap gap-2">
          {canAssign && (
            <Button variant="outline" size="sm" disabled={selected.size === 0} onClick={() => { setFeedback(null); setAssignOpen(true); }}>
              <UserPlus aria-hidden className="size-4" /> Assign selected
            </Button>
          )}
          {canExport && (
            <Button variant="outline" size="sm" onClick={() => { setFeedback(null); setExportOpen(true); }}>
              <Download aria-hidden className="size-4" /> Export CSV
            </Button>
          )}
        </div>
      </div>
      {!assignOpen && !exportOpen && <FormMessage feedback={feedback} />}

      <div className="overflow-x-auto border border-border bg-surface">
        <table className="w-full min-w-[760px] text-left text-sm">
          <caption className="sr-only">Leads</caption>
          <thead>
            <tr>
              {canAssign && (
                <Th className="w-10">
                  <input type="checkbox" aria-label="Select all leads on this page" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))} className="size-4" />
                </Th>
              )}
              <Th>Lead</Th>
              <Th>Status</Th>
              <Th>Source</Th>
              <Th>Assignee</Th>
              <Th>Partner</Th>
              <Th className="text-right">Score</Th>
              <Th>Created</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-surface-2/60">
                {canAssign && (
                  <Td>
                    <input type="checkbox" aria-label={`Select ${r.name}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} className="size-4" />
                  </Td>
                )}
                <Td>
                  <Link href={`/admin/leads/${r.id}`} className="font-medium underline-offset-2 hover:underline">{r.name}</Link>
                  <p className="text-xs text-muted">{r.phone ?? r.email ?? "No contact"}{r.interests > 0 ? ` · ${r.interests} project${r.interests === 1 ? "" : "s"}` : ""}</p>
                </Td>
                <Td><LeadStatusBadge status={r.status} /></Td>
                <Td>{sourceLabel(r.source)}</Td>
                <Td>{r.assigneeName ?? <span className="text-muted">Unassigned</span>}</Td>
                <Td>{r.partnerName ?? <span className="text-muted">—</span>}</Td>
                <Td className="text-right tabular-nums">{r.score}</Td>
                <Td className="whitespace-nowrap">{formatDateIST(r.createdAt)}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Drawer open={assignOpen} onOpenChange={setAssignOpen} title="Assign leads" description={`${selected.size} selected lead${selected.size === 1 ? "" : "s"} will be reassigned.`}>
        <div className="space-y-4">
          <Labeled label="Assign to">
            <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className={inputClass}>
              <option value="auto">Round-robin across sales executives</option>
              {executives.map((e) => (
                <option key={e.id} value={e.id}>{e.name}</option>
              ))}
            </select>
          </Labeled>
          <FormMessage feedback={feedback} />
          <Button onClick={bulkAssign} disabled={busy || selected.size === 0}>{busy ? "Assigning…" : "Assign"}</Button>
        </div>
      </Drawer>

      <Drawer open={exportOpen} onOpenChange={setExportOpen} title="Export leads" description="Exports every lead matching the current filters, not only this page. Personal data leaves the platform, so the export is recorded with your reason.">
        <div className="space-y-4">
          <Labeled label="Reason for export" error={reasonError} hint="Shown in the audit log.">
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={300} aria-invalid={!!reasonError} className={`${inputClass} py-2`} />
          </Labeled>
          <FormMessage feedback={feedback} />
          <Button onClick={exportCsv} disabled={busy}>{busy ? "Preparing…" : "Download CSV"}</Button>
        </div>
      </Drawer>
    </div>
  );
}
