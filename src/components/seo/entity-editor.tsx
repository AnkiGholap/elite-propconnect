"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { callApi } from "@/components/admin/api";
import { Button } from "@/components/ui/button";
import { Field, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { seoChecklist } from "@/features/seo/checks";
import { SEO_DESCRIPTION_RANGE, SEO_TITLE_RANGE, type SeoEntityKind, type SeoFields } from "@/features/seo/schema";
import { Checklist } from "./checklist";

type Props = { kind: SeoEntityKind; id: string; entityTitle: string; siteUrl: string; initial: SeoFields };

const counter = (n: number, r: { min: number; max: number }) => `${n} characters (aim for ${r.min}-${r.max})`;

export function EntitySeoEditor({ kind, id, entityTitle, siteUrl, initial }: Props) {
  const router = useRouter();
  const [v, setV] = useState({
    title: initial.title ?? "",
    description: initial.description ?? "",
    canonical: initial.canonical ?? "",
    ogTitle: initial.ogTitle ?? "",
    ogDescription: initial.ogDescription ?? "",
    ogImage: initial.ogImage ?? "",
    noindex: initial.noindex,
  });
  const [approved, setApproved] = useState(initial.approved);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => {
    setV((p) => ({ ...p, [k]: val }));
    setDirty(true);
  };

  const live = seoChecklist(
    { ...initial, title: v.title || undefined, description: v.description || undefined, canonical: v.canonical || undefined, ogImage: v.ogImage || undefined, noindex: v.noindex },
    entityTitle,
    siteUrl,
  );

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setFields({});
    const res = await callApi(`/api/admin/seo/entities/${kind}/${id}`, "PATCH", v);
    setBusy(false);
    if (!res.ok) {
      setFields(res.error.fields ?? {});
      setMsg({ tone: "danger", text: res.error.message });
      return;
    }
    setApproved(false);
    setDirty(false);
    setMsg({ tone: "success", text: "SEO fields saved. Approval was reset; approve again after review." });
    router.refresh();
  }

  async function approval(next: boolean) {
    setBusy(true);
    setMsg(null);
    const res = await callApi(`/api/admin/seo/entities/${kind}/${id}/approval`, "POST", { approved: next });
    setBusy(false);
    if (!res.ok) {
      setMsg({ tone: "danger", text: res.error.message });
      return;
    }
    setApproved(next);
    setMsg({ tone: "success", text: next ? "SEO approved." : "Approval withdrawn." });
    router.refresh();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <form onSubmit={save} className="space-y-4" noValidate>
        <Field label="SEO title" value={v.title} maxLength={120} onChange={(e) => set("title", e.target.value)} error={fields.title} hint={counter((v.title || entityTitle).length, SEO_TITLE_RANGE) + (v.title ? "" : " - using the page title")} />
        <TextArea label="Meta description" value={v.description} maxLength={320} onChange={(e) => set("description", e.target.value)} error={fields.description} hint={counter(v.description.length, SEO_DESCRIPTION_RANGE)} />
        <Field label="Canonical URL" value={v.canonical} onChange={(e) => set("canonical", e.target.value)} error={fields.canonical} hint="Optional. A path such as /blog/example, or a URL on this site." />
        <Field label="Social title" value={v.ogTitle} maxLength={120} onChange={(e) => set("ogTitle", e.target.value)} error={fields.ogTitle} hint="Optional. Defaults to the SEO title." />
        <TextArea label="Social description" value={v.ogDescription} maxLength={320} onChange={(e) => set("ogDescription", e.target.value)} error={fields.ogDescription} />
        <Field label="Social image" value={v.ogImage} onChange={(e) => set("ogImage", e.target.value)} error={fields.ogImage} hint="A path or http(s) URL. 1200 x 630 works well." />
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" checked={v.noindex} onChange={(e) => set("noindex", e.target.checked)} className="size-5 accent-burgundy" />
          <span>Ask search engines not to index this page (noindex)</span>
        </label>
        <div aria-live="polite">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</div>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={busy || !dirty}>{busy ? "Working…" : "Save SEO fields"}</Button>
          {approved ? (
            <Button type="button" variant="outline" disabled={busy || dirty} onClick={() => approval(false)}>Withdraw approval</Button>
          ) : (
            <Button type="button" variant="champagne" disabled={busy || dirty} onClick={() => approval(true)}>Approve SEO</Button>
          )}
        </div>
        {dirty && <p className="text-sm text-muted">Save your changes before approving.</p>}
      </form>
      <aside aria-label="SEO checklist" className="space-y-3">
        <h2 className="text-2xl">Checklist</h2>
        <Checklist items={live} />
        <p className="text-sm text-muted">Approval records that someone reviewed these fields. It does not guarantee rankings or indexing.</p>
      </aside>
    </div>
  );
}
