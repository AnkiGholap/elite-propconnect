"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import { CHANNEL_LABEL, CREATIVE_FORMATS, FORMAT_KEYS, LOCALES, OBJECTIVES, POST_CHANNELS, type ContentLocale, type ContentObjective, type CreativeFormat, type PostChannel } from "@/features/marketing/constants";
import type { PublishedProjectOption, ContentDraft } from "@/server/services/marketing-content";
import { Composer, type Exported } from "./composer";
import { IntegrationBadge, Fieldset, postAsset } from "./ui";

type ProviderLite = { provider: string; status: string; reason: string | null };

const CHANNEL_PROVIDER: Record<PostChannel, string | null> = { INSTAGRAM: "meta", FACEBOOK: "meta", WHATSAPP_CHANNEL: null, WHATSAPP_STATUS: null };

export function ContentStudio({ projects, providers, canDraft }: { projects: PublishedProjectOption[]; providers: ProviderLite[]; canDraft: boolean }) {
  const router = useRouter();
  const [projectId, setProjectId] = useState(projects[0]!.id);
  const [objective, setObjective] = useState<ContentObjective>("AWARENESS");
  const [format, setFormat] = useState<CreativeFormat>("1080x1350");
  const [locale, setLocale] = useState<ContentLocale>("en-IN");
  const [draft, setDraft] = useState<ContentDraft | null>(null);
  const [caption, setCaption] = useState("");
  const [tags, setTags] = useState("");
  const [alt, setAlt] = useState("");
  const [exported, setExported] = useState<Exported | null>(null);
  const [channels, setChannels] = useState<PostChannel[]>(["INSTAGRAM"]);
  const [generation, setGeneration] = useState(0);
  const [busy, setBusy] = useState<"generate" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const onExport = useCallback((e: Exported | null) => setExported(e), []);

  const project = projects.find((p) => p.id === projectId)!;

  async function generate() {
    setBusy("generate");
    setError(null);
    setFields({});
    const r = await callApi<ContentDraft>("/api/marketing/content/generate", "POST", { projectId, objective, format, locale, channel: "INSTAGRAM" });
    setBusy(null);
    if (!r.ok) return setError(r.error.message);
    setDraft(r.data);
    setGeneration((g) => g + 1);
    setCaption(r.data.content.caption);
    setTags(r.data.content.hashtags.join(" "));
    setAlt(r.data.content.altText);
    setExported(null);
  }

  const hashtags = tags.split(/\s+/).filter(Boolean);
  const badTag = hashtags.find((t) => !/^#[\p{L}\p{N}_]{1,60}$/u.test(t));

  async function save() {
    if (!draft || !exported) return;
    setError(null);
    const f: Record<string, string> = {};
    if (alt.trim().length < 5) f.altText = "Alt text is required (at least 5 characters).";
    if (badTag) f.hashtags = `"${badTag}" is not a valid hashtag.`;
    if (!caption.trim()) f.caption = "Caption is required.";
    if (channels.length === 0) f.channels = "Choose at least one channel.";
    setFields(f);
    if (Object.keys(f).length) return;
    setBusy("save");
    const up = await postAsset(exported.blob, exported.name);
    if (!up.ok) {
      setBusy(null);
      return setError(up.message);
    }
    const cr = await callApi<{ id: string }>("/api/marketing/creatives", "POST", {
      projectId: draft.facts.projectId,
      projectVersionId: draft.facts.projectVersionId,
      objective,
      locale,
      format,
      caption,
      hashtags,
      landingUrl: draft.content.landingUrl,
      altText: alt,
      storageKey: up.key,
    });
    if (!cr.ok) {
      setBusy(null);
      setFields(cr.error.fields ?? {});
      return setError(cr.error.message);
    }
    const po = await callApi<{ id: string }>("/api/marketing/posts", "POST", { creativeId: cr.data.id, channels });
    setBusy(null);
    if (!po.ok) return setError(po.error.message);
    router.push(`/admin/marketing/posts/${po.data.id}`);
  }

  const toggle = (c: PostChannel) => setChannels((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  return (
    <div className="space-y-8">
      <section aria-labelledby="s1" className="border border-border bg-surface p-5">
        <h2 id="s1" className="mb-4 text-2xl">1. Choose the source</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField label="Published project" value={projectId} onChange={(e) => { setProjectId(e.target.value); setDraft(null); }}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.locality}</option>)}
          </SelectField>
          <SelectField label="Objective" value={objective} onChange={(e) => { setObjective(e.target.value as ContentObjective); setDraft(null); }}>
            {Object.entries(OBJECTIVES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectField>
          <SelectField label="Format" value={format} onChange={(e) => { setFormat(e.target.value as CreativeFormat); setDraft(null); }}>
            {FORMAT_KEYS.map((k) => <option key={k} value={k}>{CREATIVE_FORMATS[k].label} ({k})</option>)}
          </SelectField>
          <SelectField label="Language" value={locale} onChange={(e) => { setLocale(e.target.value as ContentLocale); setDraft(null); }} hint={locale === "hi-IN" ? "Have a Hindi speaker review before approval." : undefined}>
            {Object.entries(LOCALES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectField>
        </div>
        <p className="mt-3 text-sm text-muted">Using published version {project.versionNumber} of {project.name}{project.reraNumber ? ` · RERA ${project.reraNumber}` : ""}.</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button onClick={generate} disabled={!canDraft || busy !== null}>{busy === "generate" ? "Generating…" : draft ? "Regenerate" : "Generate content"}</Button>
          {!canDraft && <span className="text-sm text-muted">marketing:draft is required.</span>}
        </div>
        <p className="mt-3 text-xs text-muted">AI writing assist is unavailable: no provider is configured. Copy comes from fixed templates and the published facts.</p>
      </section>

      <div aria-live="polite" className="space-y-3">{error && <Notice tone="danger">{error}</Notice>}</div>

      {draft && (
        <>
          <section aria-labelledby="s2" className="border border-border bg-surface p-5">
            <h2 id="s2" className="mb-1 text-2xl">2. Edit the copy</h2>
            <p className="mb-4 text-sm text-muted">Generated from project version {draft.facts.versionNumber}. If the project is republished before this post goes out, the post is flagged stale and will not publish.</p>
            {draft.content.warnings.map((w) => <div key={w} className="mb-3"><Notice tone="warning">{w}</Notice></div>)}
            <div className="grid gap-4 lg:grid-cols-2">
              <TextArea label="Caption" value={caption} onChange={(e) => setCaption(e.target.value)} error={fields.caption} hint={`${caption.length + tags.length} characters including hashtags. Instagram allows 2,200.`} className="[&_textarea]:min-h-64" />
              <div className="space-y-4">
                <Field label="Hashtags" value={tags} onChange={(e) => setTags(e.target.value)} error={fields.hashtags ?? (badTag ? `"${badTag}" is not a valid hashtag.` : undefined)} hint="Separate with spaces." />
                <Field label="Landing URL (tracked)" value={draft.content.landingUrl} readOnly hint="Fixed so attribution stays accurate. UTM tags are added automatically." />
                <Field label="Alt text (required)" value={alt} onChange={(e) => setAlt(e.target.value)} required error={fields.altText} hint="Describe the image for people using screen readers." />
              </div>
            </div>
          </section>

          <section aria-labelledby="s3" className="border border-border bg-surface p-5">
            <h2 id="s3" className="mb-4 text-2xl">3. Compose the image</h2>
            <Composer key={`${generation}-${format}`} format={format} headline={draft.facts.name} subline={`${draft.facts.locality}, ${draft.facts.city}`} sources={draft.facts.media.map((m) => ({ storageKey: m.storageKey, kind: m.kind, alt: m.alt }))} onExport={onExport} />
          </section>

          <section aria-labelledby="s4" className="border border-border bg-surface p-5">
            <h2 id="s4" className="mb-4 text-2xl">4. Choose channels and save a draft</h2>
            {exported ? (
              <div className="mb-4 flex items-start gap-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={exported.previewUrl} alt={alt || "Exported creative preview"} className="h-32 w-auto border border-border" />
                <p className="text-sm text-muted">Exported {exported.mime === "image/png" ? "PNG" : "JPG"}, {(exported.blob.size / 1024).toFixed(0)} KB. Nothing is uploaded until you save the draft.</p>
              </div>
            ) : (
              <p className="mb-4 text-sm text-muted">Export the image above to continue.</p>
            )}
            <Fieldset legend="Channels">
              <ul className="space-y-2">
                {POST_CHANNELS.map((c) => {
                  const prov = CHANNEL_PROVIDER[c] ? providers.find((p) => p.provider === CHANNEL_PROVIDER[c]) : null;
                  return (
                    <li key={c}>
                      <label className="flex min-h-11 flex-wrap items-center gap-3 text-sm">
                        <input type="checkbox" checked={channels.includes(c)} onChange={() => toggle(c)} className="size-4" />
                        <span className="font-medium">{CHANNEL_LABEL[c]}</span>
                        {prov ? <IntegrationBadge status={prov.status} /> : <span className="text-muted">Manual pack. A person posts it and confirms.</span>}
                        {prov && prov.status !== "CONNECTED" && <span className="text-muted">Cannot be scheduled until connected{prov.reason ? `: ${prov.reason}` : "."}</span>}
                      </label>
                    </li>
                  );
                })}
              </ul>
              {fields.channels && <p role="alert" className="mt-2 text-xs text-danger">{fields.channels}</p>}
            </Fieldset>
            <div className="mt-4"><Button onClick={save} disabled={!canDraft || !exported || busy !== null}>{busy === "save" ? "Saving…" : "Save draft post"}</Button></div>
          </section>
        </>
      )}
    </div>
  );
}
