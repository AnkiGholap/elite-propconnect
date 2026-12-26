"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, TextArea } from "@/components/ui/field";
import { Badge, EmptyState, Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";

type Faq = { id: string; question: string; answer: string; published: boolean };

export function FaqManager({ faqs, canPublish }: { faqs: Faq[]; canPublish: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState({ question: "", answer: "", published: false });
  const [fields, setFields] = useState<Record<string, string>>({});

  async function run(fn: () => Promise<{ ok: boolean; error?: { message: string; fields?: Record<string, string> } }>, done: string) {
    setBusy(true);
    setMsg(null);
    setFields({});
    const res = await fn();
    setBusy(false);
    if (!res.ok) {
      setFields(res.error?.fields ?? {});
      setMsg({ tone: "danger", text: res.error?.message ?? "Request failed" });
      return false;
    }
    setMsg({ tone: "success", text: done });
    router.refresh();
    return true;
  }

  const startEdit = (f: Faq | null) => {
    setEditing(f ? f.id : "new");
    setDraft(f ? { question: f.question, answer: f.answer, published: f.published } : { question: "", answer: "", published: false });
    setFields({});
  };

  async function save() {
    const ok = await run(() => (editing === "new" ? callApi("/api/admin/cms/faqs", "POST", draft) : callApi(`/api/admin/cms/faqs/${editing}`, "PATCH", draft)), "FAQ saved.");
    if (ok) setEditing(null);
  }

  async function move(i: number, d: -1 | 1) {
    const ids = faqs.map((f) => f.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    await run(() => callApi("/api/admin/cms/faqs/reorder", "POST", { ids }), "Order updated.");
  }

  return (
    <div className="space-y-4">
      <div aria-live="polite">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</div>
      {faqs.length === 0 && editing !== "new" && <EmptyState title="No FAQs yet" body="Add the first question. Only published FAQs appear on the public FAQ page." />}
      <ol className="space-y-3">
        {faqs.map((f, i) => (
          <li key={f.id} className="border border-border bg-surface p-4">
            {editing === f.id ? (
              <FaqForm draft={draft} setDraft={setDraft} fields={fields} canPublish={canPublish} busy={busy} onSave={save} onCancel={() => setEditing(null)} />
            ) : (
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{f.question}</p>
                  <p className="mt-1 whitespace-pre-line text-sm text-muted">{f.answer}</p>
                  <p className="mt-2">{f.published ? <Badge tone="success">Published</Badge> : <Badge>Hidden</Badge>}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={`Move question ${i + 1} up`}><ArrowUp aria-hidden className="size-4" /></Button>
                  <Button type="button" size="sm" variant="outline" disabled={busy || i === faqs.length - 1} onClick={() => move(i, 1)} aria-label={`Move question ${i + 1} down`}><ArrowDown aria-hidden className="size-4" /></Button>
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => startEdit(f)}>Edit<span className="sr-only"> question {i + 1}</span></Button>
                  {canPublish && (
                    <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => window.confirm("Delete this FAQ?") && run(() => callApi(`/api/admin/cms/faqs/${f.id}`, "DELETE"), "FAQ deleted.")}>
                      Delete<span className="sr-only"> question {i + 1}</span>
                    </Button>
                  )}
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>
      {editing === "new" ? (
        <div className="border border-border bg-surface p-4">
          <FaqForm draft={draft} setDraft={setDraft} fields={fields} canPublish={canPublish} busy={busy} onSave={save} onCancel={() => setEditing(null)} />
        </div>
      ) : (
        <Button type="button" onClick={() => startEdit(null)}>Add FAQ</Button>
      )}
    </div>
  );
}

function FaqForm({ draft, setDraft, fields, canPublish, busy, onSave, onCancel }: { draft: { question: string; answer: string; published: boolean }; setDraft: (d: { question: string; answer: string; published: boolean }) => void; fields: Record<string, string>; canPublish: boolean; busy: boolean; onSave: () => void; onCancel: () => void }) {
  return (
    <div className="space-y-3">
      <Field label="Question" value={draft.question} maxLength={300} onChange={(e) => setDraft({ ...draft, question: e.target.value })} error={fields.question} />
      <TextArea label="Answer" value={draft.answer} rows={4} maxLength={4000} onChange={(e) => setDraft({ ...draft, answer: e.target.value })} error={fields.answer} />
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" className="size-4" checked={draft.published} disabled={!canPublish} onChange={(e) => setDraft({ ...draft, published: e.target.checked })} />
        Published on the public FAQ page{!canPublish && " (needs publish permission)"}
      </label>
      <div className="flex gap-2">
        <Button type="button" disabled={busy} onClick={onSave}>{busy ? "Saving…" : "Save"}</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
