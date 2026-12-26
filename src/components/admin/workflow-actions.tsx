"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/status";
import { ACTION_LABEL, type ActionKey, type ActionMap } from "@/features/projects/workflow";
import { callApi } from "./api";

const ENDPOINT: Record<Exclude<ActionKey, "save">, string> = {
  submit: "submit-review",
  requestChanges: "request-changes",
  approve: "approve",
  publish: "publish",
  archive: "archive",
  restore: "restore",
};
const ORDER: Exclude<ActionKey, "save">[] = ["submit", "approve", "requestChanges", "publish", "archive", "restore"];
const NOTE: Partial<Record<ActionKey, { required: boolean; label: string }>> = {
  submit: { required: false, label: "Note for reviewers (optional)" },
  approve: { required: false, label: "Approval note (optional)" },
  requestChanges: { required: true, label: "What needs to change?" },
  archive: { required: false, label: "Reason (optional)" },
};
const CONFIRM: Partial<Record<ActionKey, string>> = {
  publish: "Publishing makes this version visible on the public website.",
  archive: "Archiving removes the project from the public website immediately.",
};

/** Actions that stay visible (disabled with a reason) at the stage where they would normally apply. */
const SHOWN_WHEN_BLOCKED: Partial<Record<ActionKey, string[]>> = { submit: ["DRAFT"], approve: ["IN_REVIEW"], publish: ["APPROVED"] };

export function WorkflowActions({ projectId, actions, stage }: { projectId: string; actions: ActionMap; stage: string }) {
  const router = useRouter();
  const noteId = useId();
  const [pending, setPending] = useState<Exclude<ActionKey, "save"> | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const visible = ORDER.filter((k) => actions[k].permitted && (actions[k].allowed || !!SHOWN_WHEN_BLOCKED[k]?.includes(stage)));

  async function run() {
    if (!pending) return;
    setBusy(true);
    setError(null);
    const res = await callApi(`/api/admin/projects/${projectId}/${ENDPOINT[pending]}`, "POST", { note: note.trim() || null });
    setBusy(false);
    if (!res.ok) return setError(res.error.message);
    setDone(`${ACTION_LABEL[pending]} completed.`);
    setPending(null);
    setNote("");
    router.refresh();
  }

  if (visible.length === 0) return <p className="text-sm text-muted">No workflow actions are available to you for this project.</p>;

  const noteCfg = pending ? NOTE[pending] : undefined;
  return (
    <div className="space-y-3">
      <ul className="flex flex-wrap gap-2">
        {visible.map((k) => {
          const a = actions[k];
          const reasonId = `${noteId}-${k}`;
          return (
            <li key={k} className="max-w-xs">
              <Button
                type="button"
                variant={k === "archive" ? "outline" : k === "requestChanges" ? "outline" : "primary"}
                disabled={!a.allowed || busy}
                aria-describedby={!a.allowed && a.reason ? reasonId : undefined}
                onClick={() => {
                  setPending(k);
                  setNote("");
                  setError(null);
                  setDone(null);
                }}
              >
                {ACTION_LABEL[k]}
              </Button>
              {!a.allowed && a.reason && <p id={reasonId} className="mt-1 text-xs text-muted">{a.reason}</p>}
            </li>
          );
        })}
      </ul>

      {pending && (
        <div role="group" aria-label={`Confirm ${ACTION_LABEL[pending]}`} className="space-y-3 border border-border-strong bg-surface-2 p-4">
          <p className="font-medium">{ACTION_LABEL[pending]}</p>
          {CONFIRM[pending] && <p className="text-sm text-muted">{CONFIRM[pending]}</p>}
          {noteCfg && (
            <div className="space-y-1.5">
              <label htmlFor={noteId} className="text-sm font-medium">{noteCfg.label}</label>
              <textarea id={noteId} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} className="min-h-24 w-full rounded-[var(--radius)] border border-border-strong bg-surface px-3 py-2 text-[15px]" />
            </div>
          )}
          {error && <Notice tone="danger">{error}</Notice>}
          <div className="flex gap-2">
            <Button type="button" onClick={run} disabled={busy || (!!noteCfg?.required && !note.trim())}>{busy ? "Working…" : `Confirm: ${ACTION_LABEL[pending]}`}</Button>
            <Button type="button" variant="ghost" onClick={() => setPending(null)} disabled={busy}>Cancel</Button>
          </div>
        </div>
      )}
      {done && <Notice tone="success">{done}</Notice>}
    </div>
  );
}
