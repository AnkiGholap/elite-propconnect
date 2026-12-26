"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, SelectField, TextArea } from "@/components/ui/field";
import { Badge, Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import type { SiteContent } from "@/features/cms/schema";
import { formatDateTimeIST } from "@/lib/format";

type Props = {
  draft: SiteContent;
  hasDraft: boolean;
  hasLive: boolean;
  history: { n: number; at: string }[];
  can: { publish: boolean; publishBlockedBySelf: boolean };
};
type Preview = { featured: { id: string; slug: string | null; published: boolean }[]; banners: SiteContent["banners"]; testimonials: SiteContent["testimonials"] };

const newId = () => `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const linesToLinks = (t: string) =>
  t
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [label, ...rest] = l.split("|");
      return { label: (label ?? "").trim(), href: rest.join("|").trim() };
    });
const linksToLines = (l: { label: string; href: string }[]) => l.map((x) => `${x.label} | ${x.href}`).join("\n");

export function SiteEditor({ draft, hasDraft, hasLive, history, can }: Props) {
  const router = useRouter();
  const [v, setV] = useState(draft);
  const [headerText, setHeaderText] = useState(linksToLines(draft.nav.header));
  const [footerText, setFooterText] = useState(linksToLines(draft.nav.footer));
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);

  const body = (): SiteContent => ({ ...v, nav: { header: linesToLinks(headerText), footer: linesToLinks(footerText) } });

  async function call(fn: () => Promise<{ ok: boolean; error?: { message: string; fields?: Record<string, string> } }>, done: string) {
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

  const save = () => call(() => callApi("/api/admin/cms/site", "PATCH", body()), "Draft saved. Nothing is public until it is published.");

  async function showPreview() {
    if (!(await save())) return;
    const res = await callApi<Preview>("/api/admin/cms/site?preview=draft", "GET");
    if (res.ok) setPreview(res.data);
  }

  const setHome = (patch: Partial<SiteContent["home"]>) => setV((p) => ({ ...p, home: { ...p.home, ...patch } }));
  const updBanner = (i: number, patch: Partial<SiteContent["banners"][number]>) => setV((p) => ({ ...p, banners: p.banners.map((b, j) => (j === i ? { ...b, ...patch } : b)) }));
  const updTest = (i: number, patch: Partial<SiteContent["testimonials"][number]>) => setV((p) => ({ ...p, testimonials: p.testimonials.map((b, j) => (j === i ? { ...b, ...patch } : b)) }));

  const publishReason = !can.publish ? "You need the publish permission." : !hasDraft ? "Save a draft first." : can.publishBlockedBySelf ? "A different person must publish content you last edited." : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="space-y-8" noValidate>
        <fieldset disabled={busy} className="space-y-4">
          <legend className="font-display text-2xl">Homepage</legend>
          <Field label="Hero title" value={v.home.heroTitle} maxLength={120} onChange={(e) => setHome({ heroTitle: e.target.value })} error={fields["home.heroTitle"]} />
          <TextArea label="Hero subtitle" value={v.home.heroSubtitle} rows={2} maxLength={300} onChange={(e) => setHome({ heroSubtitle: e.target.value })} />
          <TextArea label="Featured project IDs (one per line, in display order)" value={v.home.featuredProjectIds.join("\n")} rows={4} onChange={(e) => setHome({ featuredProjectIds: e.target.value.split("\n").map((x) => x.trim()).filter(Boolean) })} error={fields["home.featuredProjectIds"]} hint="Only published projects can be featured; others are skipped on the public site." />
        </fieldset>

        <fieldset disabled={busy} className="space-y-4">
          <legend className="font-display text-2xl">Banners</legend>
          {v.banners.map((b, i) => (
            <div key={b.id} className="space-y-3 border border-border bg-surface p-4">
              <Field label={`Banner ${i + 1} text`} value={b.text} maxLength={200} onChange={(e) => updBanner(i, { text: e.target.value })} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Link (optional)" value={b.href ?? ""} onChange={(e) => updBanner(i, { href: e.target.value || undefined })} error={fields[`banners.${i}.href`]} />
                <SelectField label="Tone" value={b.tone} onChange={(e) => updBanner(i, { tone: e.target.value as "info" | "notice" | "success" })}>
                  <option value="info">Information</option>
                  <option value="notice">Notice</option>
                  <option value="success">Good news</option>
                </SelectField>
                <Field label="Starts (optional)" type="datetime-local" value={b.startsAt ? b.startsAt.slice(0, 16) : ""} onChange={(e) => updBanner(i, { startsAt: e.target.value ? new Date(e.target.value).toISOString() : null })} />
                <Field label="Ends (optional)" type="datetime-local" value={b.endsAt ? b.endsAt.slice(0, 16) : ""} onChange={(e) => updBanner(i, { endsAt: e.target.value ? new Date(e.target.value).toISOString() : null })} error={fields[`banners.${i}.endsAt`]} />
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={b.active} onChange={(e) => updBanner(i, { active: e.target.checked })} />Active</label>
                <Button type="button" size="sm" variant="ghost" onClick={() => setV((p) => ({ ...p, banners: p.banners.filter((_, j) => j !== i) }))}><Trash2 aria-hidden className="size-4" />Remove banner {i + 1}</Button>
              </div>
            </div>
          ))}
          {v.banners.length < 5 && <Button type="button" variant="outline" onClick={() => setV((p) => ({ ...p, banners: [...p.banners, { id: newId(), text: "", tone: "info", active: true, startsAt: null, endsAt: null }] }))}><Plus aria-hidden className="size-4" />Add banner</Button>}
        </fieldset>

        <fieldset disabled={busy} className="space-y-4">
          <legend className="font-display text-2xl">Navigation links</legend>
          <TextArea label="Header links" value={headerText} rows={4} onChange={(e) => setHeaderText(e.target.value)} hint="One per line: Label | /path or https://url (max 8)." error={fields["nav.header"]} />
          <TextArea label="Footer links" value={footerText} rows={5} onChange={(e) => setFooterText(e.target.value)} hint="One per line: Label | /path or https://url (max 12)." error={fields["nav.footer"]} />
        </fieldset>

        <fieldset disabled={busy} className="space-y-4">
          <legend className="font-display text-2xl">Testimonials</legend>
          <p className="text-sm text-muted">A testimonial can only be published once the author&apos;s consent is recorded and you say where that consent is kept.</p>
          {v.testimonials.map((t, i) => (
            <div key={t.id} className="space-y-3 border border-border bg-surface p-4">
              <TextArea label={`Quote ${i + 1}`} value={t.quote} rows={3} maxLength={500} onChange={(e) => updTest(i, { quote: e.target.value })} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Author" value={t.author} maxLength={80} onChange={(e) => updTest(i, { author: e.target.value })} />
                <Field label="Role or location (optional)" value={t.role} maxLength={80} onChange={(e) => updTest(i, { role: e.target.value })} />
              </div>
              <Field label="Where consent is recorded" value={t.consentNote} maxLength={200} onChange={(e) => updTest(i, { consentNote: e.target.value })} error={fields[`testimonials.${i}.published`]} />
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={t.consentRecorded} onChange={(e) => updTest(i, { consentRecorded: e.target.checked, ...(e.target.checked ? {} : { published: false }) })} />Written consent recorded</label>
                <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={t.published} disabled={!t.consentRecorded} onChange={(e) => updTest(i, { published: e.target.checked })} />Show on site</label>
                <Button type="button" size="sm" variant="ghost" onClick={() => setV((p) => ({ ...p, testimonials: p.testimonials.filter((_, j) => j !== i) }))}><Trash2 aria-hidden className="size-4" />Remove testimonial {i + 1}</Button>
              </div>
            </div>
          ))}
          {v.testimonials.length < 20 && <Button type="button" variant="outline" onClick={() => setV((p) => ({ ...p, testimonials: [...p.testimonials, { id: newId(), quote: "", author: "", role: "", consentRecorded: false, consentNote: "", published: false }] }))}><Plus aria-hidden className="size-4" />Add testimonial</Button>}
        </fieldset>

        <div aria-live="polite">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</div>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={busy}>{busy ? "Working…" : "Save draft"}</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={showPreview}>Save and preview</Button>
        </div>
      </form>

      <aside aria-label="Publishing" className="h-fit space-y-5 border border-border bg-surface p-4">
        <p className="flex flex-wrap gap-2">{hasDraft ? <Badge tone="warning">Unpublished draft</Badge> : <Badge tone="success">Matches live</Badge>}{!hasLive && <Badge>Nothing live yet</Badge>}</p>
        <div className="flex flex-col gap-2">
          <Button type="button" disabled={busy || !!publishReason} aria-describedby="site-publish-reason" onClick={() => window.confirm("Publish this content to the public site?") && call(() => callApi("/api/admin/cms/site/publish", "POST", {}), "Published.")}>Publish</Button>
          {publishReason && <p id="site-publish-reason" className="text-xs text-muted">{publishReason}</p>}
          {hasDraft && <Button type="button" variant="outline" disabled={busy} onClick={() => window.confirm("Discard the draft?") && call(() => callApi("/api/admin/cms/site/discard", "POST", {}), "Draft discarded.")}>Discard draft</Button>}
        </div>
        {preview && (
          <section aria-labelledby="site-prev" className="border-t border-border pt-4 text-sm">
            <h2 id="site-prev" className="mb-2 text-xl">Preview of draft</h2>
            <p className="font-medium">Featured projects</p>
            {preview.featured.length === 0 ? <p className="text-muted">None selected.</p> : (
              <ul className="list-disc pl-5">{preview.featured.map((f) => <li key={f.id}>{f.slug ?? f.id}{!f.published && <span className="text-danger"> (not published, skipped)</span>}</li>)}</ul>
            )}
            <p className="mt-3 font-medium">Banners visible now</p>
            {preview.banners.length === 0 ? <p className="text-muted">None.</p> : <ul className="list-disc pl-5">{preview.banners.map((b) => <li key={b.id}>{b.text}</li>)}</ul>}
            <p className="mt-3 font-medium">Testimonials shown</p>
            {preview.testimonials.length === 0 ? <p className="text-muted">None.</p> : <ul className="list-disc pl-5">{preview.testimonials.map((t) => <li key={t.id}>{t.author}</li>)}</ul>}
          </section>
        )}
        <section aria-labelledby="site-hist" className="border-t border-border pt-4">
          <h2 id="site-hist" className="mb-2 text-xl">Earlier live versions</h2>
          {history.length === 0 ? <p className="text-sm text-muted">None yet.</p> : (
            <ol className="space-y-2 text-sm">
              {history.map((h) => (
                <li key={h.n} className="flex items-center justify-between gap-2">
                  <span>{formatDateTimeIST(h.at)}</span>
                  {can.publish && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => window.confirm("Restore this version as live?") && call(() => callApi("/api/admin/cms/site/rollback", "POST", { revision: h.n }), "Restored.")}>Restore<span className="sr-only"> version from {formatDateTimeIST(h.at)}</span></Button>}
                </li>
              ))}
            </ol>
          )}
        </section>
      </aside>
    </div>
  );
}
