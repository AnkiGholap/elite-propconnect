"use client";

import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, SelectField, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import { UploadButton } from "@/components/admin/upload-button";
import { LOCALITY_GUIDE_FIELDS, SECTION_TYPES, slugFrom, type CmsKind, type LocalityContent, type PageContent, type PostContent, type Section } from "@/features/cms/schema";
import { Markdown } from "./markdown";
import { Sections } from "./sections";
import { WorkflowPanel, type WorkflowInfo } from "./workflow-panel";

type Content = PostContent | PageContent | LocalityContent;

export const blankContent = (kind: CmsKind): Content =>
  kind === "post"
    ? { title: "", slug: "", excerpt: "", body: "" }
    : kind === "page"
      ? { title: "", slug: "", sections: [] }
      : { city: "", name: "", slug: "", summary: "", gettingAround: "", livingHere: "", amenitiesAndSchools: "", investmentNotes: "", bestFor: [], sourcesNote: "", heroImageKey: null, heroAlt: "", latitude: null, longitude: null };

const GUIDE_LABELS: Record<(typeof LOCALITY_GUIDE_FIELDS)[number], { label: string; hint: string }> = {
  gettingAround: { label: "Getting around", hint: "Metro, bus, arterial roads, typical commute times to major hubs, and how they were checked." },
  livingHere: { label: "Living here", hint: "Neighbourhood character, noise, water and power reliability, who lives here today." },
  amenitiesAndSchools: { label: "Amenities, schools and healthcare", hint: "Name real institutions and approximate distances." },
  investmentNotes: { label: "Notes for buyers and investors", hint: "Context only. Do not promise returns or appreciation." },
};

function MarkdownField({ label, value, onChange, hint, rows = 10, error }: { label: string; value: string; onChange: (v: string) => void; hint?: string; rows?: number; error?: string }) {
  const [preview, setPreview] = useState(false);
  const hintId = useId();
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium">{label}</span>
        <button type="button" onClick={() => setPreview((p) => !p)} aria-pressed={preview} className="min-h-9 px-2 text-sm text-burgundy underline underline-offset-4">
          {preview ? "Edit" : "Preview"}
        </button>
      </div>
      {preview ? (
        <div className="min-h-24 border border-border bg-surface p-4">{value.trim() ? <Markdown source={value} /> : <p className="text-sm text-muted">Nothing to preview yet.</p>}</div>
      ) : (
        <div className="space-y-1.5">
          <textarea
            aria-label={label}
            aria-invalid={!!error}
            aria-describedby={`${hintId}`}
            value={value}
            rows={rows}
            onChange={(e) => onChange(e.target.value)}
            className="w-full rounded-[var(--radius)] border border-border-strong bg-surface px-3 py-2 font-mono text-[14px] aria-[invalid=true]:border-danger"
          />
          <p id={hintId} className="text-xs text-muted">{hint ?? "Markdown: ## headings, **bold**, *italic*, - lists, [links](https://...). HTML is not allowed."}</p>
          {error && <p role="alert" className="text-xs text-danger">{error}</p>}
        </div>
      )}
    </div>
  );
}

function SectionEditor({ sections, onChange, errors }: { sections: Section[]; onChange: (s: Section[]) => void; errors: Record<string, string> }) {
  const [adding, setAdding] = useState<Section["type"]>("text");
  const update = (i: number, patch: Partial<Section>) => onChange(sections.map((s, j) => (j === i ? ({ ...s, ...patch } as Section) : s)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= sections.length) return;
    const next = [...sections];
    [next[i], next[j]] = [next[j]!, next[i]!];
    onChange(next);
  };
  const blank = (t: Section["type"]): Section =>
    t === "hero" ? { type: "hero", heading: "", subheading: "" } : t === "text" ? { type: "text", heading: "", body: "" } : t === "list" ? { type: "list", heading: "", items: [] } : t === "faq" ? { type: "faq", heading: "", items: [] } : { type: "cta", heading: "", body: "", label: "", href: "" };
  return (
    <div className="space-y-4">
      {sections.length === 0 && <p className="border border-dashed border-border-strong p-4 text-sm text-muted">No sections yet. Add a section below.</p>}
      {sections.map((s, i) => (
        <fieldset key={i} className="space-y-3 border border-border bg-surface p-4">
          <legend className="px-1 text-sm font-medium">Section {i + 1}: {s.type}</legend>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move section ${i + 1} up`}><ArrowUp aria-hidden className="size-4" /></Button>
            <Button type="button" size="sm" variant="outline" onClick={() => move(i, 1)} disabled={i === sections.length - 1} aria-label={`Move section ${i + 1} down`}><ArrowDown aria-hidden className="size-4" /></Button>
            <Button type="button" size="sm" variant="outline" onClick={() => onChange(sections.filter((_, j) => j !== i))} aria-label={`Remove section ${i + 1}`}><Trash2 aria-hidden className="size-4" /></Button>
          </div>
          {"heading" in s && <Field label="Heading" value={s.heading} onChange={(e) => update(i, { heading: e.target.value })} error={errors[`sections.${i}.heading`]} maxLength={120} />}
          {s.type === "hero" && <Field label="Subheading" value={s.subheading} onChange={(e) => update(i, { subheading: e.target.value })} maxLength={300} />}
          {s.type === "text" && <MarkdownField label="Body" value={s.body} onChange={(v) => update(i, { body: v })} rows={8} />}
          {s.type === "list" && <TextArea label="Items (one per line)" value={s.items.join("\n")} rows={5} onChange={(e) => update(i, { items: e.target.value.split("\n").map((x) => x.trim()).filter(Boolean) })} />}
          {s.type === "faq" && (
            <div className="space-y-3">
              {s.items.map((it, j) => (
                <div key={j} className="space-y-2 border-l-2 border-border pl-3">
                  <Field label={`Question ${j + 1}`} value={it.question} onChange={(e) => update(i, { items: s.items.map((x, k) => (k === j ? { ...x, question: e.target.value } : x)) })} />
                  <TextArea label="Answer" value={it.answer} rows={3} onChange={(e) => update(i, { items: s.items.map((x, k) => (k === j ? { ...x, answer: e.target.value } : x)) })} />
                  <Button type="button" size="sm" variant="ghost" onClick={() => update(i, { items: s.items.filter((_, k) => k !== j) })}>Remove question {j + 1}</Button>
                </div>
              ))}
              <Button type="button" size="sm" variant="outline" onClick={() => update(i, { items: [...s.items, { question: "", answer: "" }] })}><Plus aria-hidden className="size-4" />Add question</Button>
            </div>
          )}
          {s.type === "cta" && (
            <>
              <Field label="Supporting text" value={s.body} onChange={(e) => update(i, { body: e.target.value })} maxLength={300} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Button label" value={s.label} onChange={(e) => update(i, { label: e.target.value })} error={errors[`sections.${i}.label`]} maxLength={40} />
                <Field label="Link (path or https URL)" value={s.href} onChange={(e) => update(i, { href: e.target.value })} error={errors[`sections.${i}.href`]} />
              </div>
            </>
          )}
        </fieldset>
      ))}
      <div className="flex flex-wrap items-end gap-3">
        <SelectField label="Add section" value={adding} onChange={(e) => setAdding(e.target.value as Section["type"])} className="w-48">
          {SECTION_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </SelectField>
        <Button type="button" variant="outline" onClick={() => onChange([...sections, blank(adding)])}><Plus aria-hidden className="size-4" />Add</Button>
      </div>
    </div>
  );
}

export function EntityEditor({ kind, id, initial, workflow }: { kind: CmsKind; id?: string; initial: Content; workflow?: WorkflowInfo }) {
  const router = useRouter();
  const isNew = !id;
  const [v, setV] = useState<Content>(initial);
  const [slugTouched, setSlugTouched] = useState(!isNew);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  const s = (k: string) => String((v as unknown as Record<string, unknown>)[k] ?? "");
  const set = (patch: Record<string, unknown>) => {
    setV((p) => ({ ...p, ...patch }) as Content);
    setDirty(true);
  };
  const titleSource = kind === "locality" ? `${s("name")}` : s("title");
  const suggestedSlug = useMemo(() => (kind === "locality" ? slugFrom(`${s("name")} ${s("city")}`) : slugFrom(titleSource)), [kind, v]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(): Promise<boolean> {
    setBusy(true);
    setMsg(null);
    setFields({});
    const res = isNew ? await callApi<{ id: string }>(`/api/admin/cms/${segment(kind)}`, "POST", v) : await callApi(`/api/admin/cms/${segment(kind)}/${id}`, "PATCH", v);
    setBusy(false);
    if (!res.ok) {
      setFields(res.error.fields ?? {});
      setMsg({ tone: "danger", text: res.error.message });
      return false;
    }
    setDirty(false);
    if (isNew) router.push(`/admin/cms/${segment(kind)}/${(res.data as { id: string }).id}`);
    else {
      setMsg({ tone: "success", text: workflow?.status === "PUBLISHED" ? "Saved as a pending draft. The live version is unchanged until published." : "Draft saved." });
      router.refresh();
    }
    return true;
  }

  const canWrite = workflow ? workflow.can.write : true;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="space-y-5"
        noValidate
      >
        <fieldset disabled={!canWrite || busy} className="space-y-5">
          <legend className="sr-only">Content</legend>
          {kind === "locality" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="City" required value={s("city")} onChange={(e) => set({ city: e.target.value })} error={fields.city} maxLength={60} />
              <Field label="Locality name" required value={s("name")} onChange={(e) => set({ name: e.target.value })} error={fields.name} maxLength={80} />
            </div>
          ) : (
            <Field label="Title" required value={s("title")} onChange={(e) => set({ title: e.target.value })} error={fields.title} maxLength={140} />
          )}
          <Field
            label="URL slug"
            required
            value={s("slug")}
            placeholder={suggestedSlug}
            onChange={(e) => {
              setSlugTouched(true);
              set({ slug: e.target.value });
            }}
            onFocus={() => {
              if (!s("slug") && suggestedSlug) set({ slug: suggestedSlug });
            }}
            error={fields.slug}
            hint={slugTouched || s("slug") ? "Changing the slug of a published item creates a permanent redirect from the old address." : "Suggested from the title; edit if needed."}
            maxLength={80}
          />

          {kind === "post" && (
            <>
              <TextArea label="Excerpt" value={s("excerpt")} rows={3} maxLength={300} onChange={(e) => set({ excerpt: e.target.value })} error={fields.excerpt} hint={`${s("excerpt").length}/300. Shown in the blog list and used as the default description.`} />
              <MarkdownField label="Body" value={s("body")} onChange={(b) => set({ body: b })} rows={18} error={fields.body} />
            </>
          )}

          {kind === "page" && <SectionEditor sections={(v as PageContent).sections} onChange={(sec) => set({ sections: sec })} errors={fields} />}

          {kind === "locality" && (
            <>
              <MarkdownField label="Overview" value={s("summary")} onChange={(x) => set({ summary: x })} rows={6} hint="Two or three paragraphs in your own words. Markdown allowed." error={fields.summary} />
              {LOCALITY_GUIDE_FIELDS.map((f) => (
                <MarkdownField key={f} label={GUIDE_LABELS[f].label} value={s(f)} onChange={(x) => set({ [f]: x })} rows={7} hint={GUIDE_LABELS[f].hint} error={fields[f]} />
              ))}
              <Field label="Best suited to (comma separated)" value={(v as LocalityContent).bestFor.join(", ")} onChange={(e) => set({ bestFor: e.target.value.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 8) })} hint="For example: first-time buyers, families, IT professionals." />
              <TextArea label="Sources and verification" value={s("sourcesNote")} rows={2} maxLength={500} onChange={(e) => set({ sourcesNote: e.target.value })} error={fields.sourcesNote} hint="Where the facts come from and when they were last checked (site visit, municipal records, transit authority)." />
              <div className="space-y-3 border border-border bg-surface p-4">
                <p className="text-sm font-medium">Hero image</p>
                <UploadButton purpose="cms-media" accept="image/jpeg,image/png,image/webp" label={(v as LocalityContent).heroImageKey ? "Replace image" : "Upload image"} onUploaded={(r) => set({ heroImageKey: r.key })} />
                <Field label="Image key" value={(v as LocalityContent).heroImageKey ?? ""} onChange={(e) => set({ heroImageKey: e.target.value || null })} error={fields.heroImageKey} hint="Filled automatically after upload." />
                <Field label="Alt text" value={s("heroAlt")} onChange={(e) => set({ heroAlt: e.target.value })} error={fields.heroAlt} maxLength={200} hint="Describe what the image shows. Required to publish." />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Latitude" inputMode="decimal" value={(v as LocalityContent).latitude ?? ""} onChange={(e) => set({ latitude: e.target.value === "" ? null : e.target.value })} error={fields.latitude} />
                <Field label="Longitude" inputMode="decimal" value={(v as LocalityContent).longitude ?? ""} onChange={(e) => set({ longitude: e.target.value === "" ? null : e.target.value })} error={fields.longitude} />
              </div>
            </>
          )}
        </fieldset>

        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        <div className="flex flex-wrap items-center gap-3">
          {canWrite && <Button type="submit" disabled={busy}>{busy ? "Saving…" : isNew ? "Create draft" : "Save draft"}</Button>}
          {kind === "page" && (
            <Button type="button" variant="outline" onClick={() => setShowPreview((p) => !p)} aria-pressed={showPreview}>{showPreview ? "Hide preview" : "Preview page"}</Button>
          )}
          {dirty && !isNew && <span className="text-sm text-warning" role="status">Unsaved changes</span>}
        </div>
        {kind === "page" && showPreview && (
          <section aria-label="Page preview" className="border border-border bg-bg p-6">
            <h2 className="mb-6 font-display text-4xl">{s("title") || "Untitled"}</h2>
            <Sections sections={(v as PageContent).sections.filter((x) => x.type !== "cta" || x.href)} />
          </section>
        )}
      </form>

      {workflow && id && <WorkflowPanel kind={kind} id={id} info={workflow} dirty={dirty} saveFirst={save} />}
      {isNew && (
        <aside className="h-fit border border-border bg-surface p-4 text-sm text-muted">
          <p className="font-medium text-text">How publishing works</p>
          <p className="mt-2">Create the draft, submit it for review, and a second person with publish rights approves it. Publishing is blocked until the content checklist passes.</p>
        </aside>
      )}
    </div>
  );
}

const segment = (kind: CmsKind) => (kind === "post" ? "posts" : kind === "page" ? "pages" : "localities");
