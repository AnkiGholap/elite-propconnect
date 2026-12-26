"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Badge, EmptyState, Notice } from "@/components/ui/status";
import { formatDateTimeIST } from "@/lib/format";
import { api } from "./api";

type Task = { overdue?: boolean; id: string; title: string; dueAt: Date | string | null; doneAt: Date | string | null; leadId: string | null; lead?: { name: string } | null };

/** Interprets a datetime-local value as India Standard Time regardless of the browser's zone. */
const istToIso = (v: string) => (v ? new Date(`${v}:00+05:30`).toISOString() : null);

export function TaskForm({ leads, defaultLeadId }: { leads: { id: string; name: string }[]; defaultLeadId?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    setState(null);
    setFields({});
    const res = await api("/api/partner/tasks", { body: { title: f.get("title"), dueAt: istToIso(String(f.get("dueAt") ?? "")), leadId: f.get("leadId") || null } });
    setBusy(false);
    if (res.ok) {
      form.reset();
      setState({ tone: "success", text: "Task added." });
      router.refresh();
    } else {
      setState({ tone: "danger", text: res.message });
      setFields(res.fields);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
      <Field name="title" label="Task" required maxLength={160} className="sm:col-span-2" error={fields.title} />
      <Field name="dueAt" label="Due (India time)" type="datetime-local" error={fields.dueAt} />
      <SelectField name="leadId" label="Related lead (optional)" defaultValue={defaultLeadId ?? ""}>
        <option value="">None</option>
        {leads.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </SelectField>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={busy}>{busy ? "Adding..." : "Add task"}</Button>
        {state && <div className="mt-3"><Notice tone={state.tone}>{state.text}</Notice></div>}
      </div>
    </form>
  );
}

export function TaskList({ tasks, doneView }: { tasks: Task[]; doneView: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(id: string, run: () => ReturnType<typeof api>) {
    setBusy(id);
    setError(null);
    const res = await run();
    setBusy(null);
    res.ok ? router.refresh() : setError(res.message);
  }

  if (tasks.length === 0) return <EmptyState title={doneView ? "Nothing completed yet" : "No open tasks"} body={doneView ? "Completed tasks appear here." : "Add a follow-up above to keep your pipeline moving."} />;

  return (
    <div>
      {error && <Notice tone="danger">{error}</Notice>}
      <ul className="divide-y divide-border border border-border bg-surface">
        {tasks.map((t) => {
          const overdue = !t.doneAt && t.overdue;
          return (
            <li key={t.id} className="flex flex-wrap items-center gap-3 p-4">
              <input
                type="checkbox"
                aria-label={`${t.doneAt ? "Reopen" : "Complete"} ${t.title}`}
                checked={!!t.doneAt}
                disabled={busy === t.id}
                onChange={() => act(t.id, () => api(`/api/partner/tasks/${t.id}`, { method: "PATCH", body: { done: !t.doneAt } }))}
                className="size-5 accent-burgundy"
              />
              <div className="min-w-0 flex-1">
                <p className={t.doneAt ? "text-muted line-through" : "font-medium"}>{t.title}</p>
                <p className="text-sm text-muted">
                  {t.dueAt ? formatDateTimeIST(t.dueAt) : "No due date"}
                  {t.leadId && <> · <Link href={`/partner/leads/${t.leadId}`} className="underline underline-offset-4">{t.lead?.name ?? "Lead"}</Link></>}
                </p>
              </div>
              {overdue && <Badge tone="danger">Overdue</Badge>}
              <Button type="button" size="sm" variant="ghost" disabled={busy === t.id} onClick={() => act(t.id, () => api(`/api/partner/tasks/${t.id}`, { method: "DELETE" }))}>
                Delete<span className="sr-only"> {t.title}</span>
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
