"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { callApi } from "@/components/admin/api";
import { TableShell, Td, Th } from "@/components/admin/page";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { EmptyState, Notice } from "@/components/ui/status";
import { CALENDAR_KINDS, CALENDAR_STATUSES, KEYWORD_INTENTS, KEYWORD_STATUSES, type CalendarItem, type KeywordItem } from "@/features/seo/planning";

type Kind = "keywords" | "calendar";

function useCrud(kind: Kind) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  async function create(body: unknown) {
    setBusy(true);
    setMsg(null);
    setFields({});
    const res = await callApi(`/api/admin/seo/planning/${kind}`, "POST", body);
    setBusy(false);
    if (!res.ok) {
      setFields(res.error.fields ?? {});
      setMsg({ tone: "danger", text: res.error.message });
      return false;
    }
    setMsg({ tone: "success", text: "Added." });
    router.refresh();
    return true;
  }
  async function patch(id: string, body: unknown) {
    setBusy(true);
    const res = await callApi(`/api/admin/seo/planning/${kind}/${id}`, "PATCH", body);
    setBusy(false);
    if (!res.ok) setMsg({ tone: "danger", text: res.error.message });
    else router.refresh();
  }
  async function remove(id: string, label: string) {
    if (!window.confirm(`Delete "${label}"?`)) return;
    setBusy(true);
    const res = await callApi(`/api/admin/seo/planning/${kind}/${id}`, "DELETE");
    setBusy(false);
    if (!res.ok) setMsg({ tone: "danger", text: res.error.message });
    else router.refresh();
  }
  return { busy, fields, msg, create, patch, remove };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const selectClass = "min-h-11 rounded-[var(--radius)] border border-border-strong bg-surface px-2 text-sm";

export function KeywordPlan({ items }: { items: KeywordItem[] }) {
  const { busy, fields, msg, create, patch, remove } = useCrud("keywords");
  const [keyword, setKeyword] = useState("");
  const [intent, setIntent] = useState<string>("informational");
  const [city, setCity] = useState("");
  const [targetPath, setTargetPath] = useState("");

  return (
    <section aria-labelledby="kw-h" className="space-y-4">
      <h2 id="kw-h" className="text-2xl">Keyword plan</h2>
      <form
        className="grid gap-4 border border-border bg-surface p-5 sm:grid-cols-2"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (await create({ keyword, intent, city, targetPath })) {
            setKeyword("");
            setCity("");
            setTargetPath("");
          }
        }}
      >
        <Field label="Keyword" required value={keyword} onChange={(e) => setKeyword(e.target.value)} error={fields.keyword} />
        <SelectField label="Search intent" value={intent} onChange={(e) => setIntent(e.target.value)}>
          {KEYWORD_INTENTS.map((i) => <option key={i} value={i}>{cap(i)}</option>)}
        </SelectField>
        <Field label="City" value={city} onChange={(e) => setCity(e.target.value)} error={fields.city} />
        <Field label="Target page path" value={targetPath} onChange={(e) => setTargetPath(e.target.value)} placeholder="/blog/..." error={fields.targetPath} />
        <div className="sm:col-span-2"><Button type="submit" disabled={busy}>Add keyword</Button></div>
      </form>
      <div aria-live="polite">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</div>
      {items.length === 0 ? (
        <EmptyState title="No keywords planned" body="Add the searches you want pages to answer. This is a plan, not ranking data." />
      ) : (
        <TableShell caption="Keyword plan">
          <thead><tr><Th>Keyword</Th><Th>Intent</Th><Th>City</Th><Th>Target</Th><Th>Status</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
          <tbody>
            {items.map((k) => (
              <tr key={k.id}>
                <Td className="font-medium">{k.keyword}</Td>
                <Td>{cap(k.intent)}</Td>
                <Td>{k.city ?? "—"}</Td>
                <Td className="break-all font-mono text-xs">{k.targetPath ?? "—"}</Td>
                <Td>
                  <select aria-label={`Status of ${k.keyword}`} value={k.status} disabled={busy} onChange={(e) => patch(k.id, { ...k, status: e.target.value })} className={selectClass}>
                    {KEYWORD_STATUSES.map((s) => <option key={s} value={s}>{cap(s)}</option>)}
                  </select>
                </Td>
                <Td><Button size="sm" variant="danger" disabled={busy} onClick={() => remove(k.id, k.keyword)} aria-label={`Delete ${k.keyword}`}>Delete</Button></Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
    </section>
  );
}

export function EditorialCalendar({ items }: { items: CalendarItem[] }) {
  const { busy, fields, msg, create, patch, remove } = useCrud("calendar");
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<string>("post");
  const [dueDate, setDueDate] = useState("");
  const [keyword, setKeyword] = useState("");
  const sorted = [...items].sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  return (
    <section aria-labelledby="cal-h" className="space-y-4">
      <h2 id="cal-h" className="text-2xl">Editorial calendar</h2>
      <form
        className="grid gap-4 border border-border bg-surface p-5 sm:grid-cols-2"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (await create({ title, kind, dueDate, keyword })) {
            setTitle("");
            setKeyword("");
          }
        }}
      >
        <Field label="Working title" required value={title} onChange={(e) => setTitle(e.target.value)} error={fields.title} />
        <SelectField label="Content type" value={kind} onChange={(e) => setKind(e.target.value)}>
          {CALENDAR_KINDS.map((k) => <option key={k} value={k}>{cap(k)}</option>)}
        </SelectField>
        <Field label="Due date" type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} error={fields.dueDate} />
        <Field label="Target keyword" value={keyword} onChange={(e) => setKeyword(e.target.value)} error={fields.keyword} />
        <div className="sm:col-span-2"><Button type="submit" disabled={busy}>Add to calendar</Button></div>
      </form>
      <div aria-live="polite">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</div>
      {sorted.length === 0 ? (
        <EmptyState title="Nothing scheduled" body="Plan upcoming posts, guides and page updates here." />
      ) : (
        <TableShell caption="Editorial calendar">
          <thead><tr><Th>Due</Th><Th>Title</Th><Th>Type</Th><Th>Keyword</Th><Th>Status</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
          <tbody>
            {sorted.map((c) => (
              <tr key={c.id}>
                <Td className="whitespace-nowrap tabular-nums">{c.dueDate}</Td>
                <Td className="font-medium">{c.title}</Td>
                <Td>{cap(c.kind)}</Td>
                <Td>{c.keyword ?? "—"}</Td>
                <Td>
                  <select aria-label={`Status of ${c.title}`} value={c.status} disabled={busy} onChange={(e) => patch(c.id, { ...c, status: e.target.value })} className={selectClass}>
                    {CALENDAR_STATUSES.map((s) => <option key={s} value={s}>{cap(s)}</option>)}
                  </select>
                </Td>
                <Td><Button size="sm" variant="danger" disabled={busy} onClick={() => remove(c.id, c.title)} aria-label={`Delete ${c.title}`}>Delete</Button></Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
    </section>
  );
}
