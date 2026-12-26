"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import { fromIstInput, toIstInput } from "@/features/marketing/calendar";
import { CAMPAIGN_OBJECTIVES, META_HOUSING_MAX_RADIUS_KM, META_HOUSING_MIN_RADIUS_KM } from "@/features/marketing/campaign-rules";
import { sameOrigin } from "@/features/marketing/utm";
import type { PublishedProjectOption } from "@/server/services/marketing-content";
import { rupees } from "./ui";

export type WizardInitial = {
  id: string;
  platform: "META" | "GOOGLE";
  name: string;
  objective: string;
  projectId: string;
  destinationUrl: string;
  dailyBudgetPaise: number;
  spendCapPaise: number;
  startsAt: string | null;
  endsAt: string | null;
  locations: { city: string; state: string; radiusKm: number | null }[];
  keywords: string[];
  ads: { headline: string; body: string; creativeId: string | null }[];
};

type Loc = { city: string; state: string; radiusKm: string };
type Ad = { headline: string; body: string; creativeId: string | null };
const STEPS = ["Platform and project", "Destination and budget", "Targeting", "Ads", "Review"] as const;

const toPaise = (v: string) => Math.round(Number(v) * 100);

export function CampaignWizard({ projects, siteOrigin, canDraft, initial }: { projects: PublishedProjectOption[]; siteOrigin: string; canDraft: boolean; initial?: WizardInitial }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [platform, setPlatform] = useState<"META" | "GOOGLE">(initial?.platform ?? "META");
  const [objective, setObjective] = useState(initial?.objective ?? "TRAFFIC");
  const [name, setName] = useState(initial?.name ?? "");
  const [projectId, setProjectId] = useState(initial?.projectId ?? projects[0]?.id ?? "");
  const project = projects.find((p) => p.id === projectId);
  const [destination, setDestination] = useState(initial?.destinationUrl ?? (projects[0] ? `${siteOrigin}/projects/${projects[0].slug}` : ""));
  const [daily, setDaily] = useState(initial ? String(initial.dailyBudgetPaise / 100) : "");
  const [cap, setCap] = useState(initial ? String(initial.spendCapPaise / 100) : "");
  const [startsAt, setStartsAt] = useState(initial?.startsAt ? toIstInput(initial.startsAt) : "");
  const [endsAt, setEndsAt] = useState(initial?.endsAt ? toIstInput(initial.endsAt) : "");
  const [locs, setLocs] = useState<Loc[]>(initial?.locations.map((l) => ({ city: l.city, state: l.state, radiusKm: l.radiusKm ? String(l.radiusKm) : "" })) ?? [{ city: projects[0]?.city ?? "", state: "", radiusKm: "30" }]);
  const [keywords, setKeywords] = useState(initial?.keywords.join("\n") ?? "");
  const [ads, setAds] = useState<Ad[]>(initial?.ads ?? [{ headline: "", body: "", creativeId: null }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const radiusLimits = platform === "META" ? `${META_HOUSING_MIN_RADIUS_KM} to ${META_HOUSING_MAX_RADIUS_KM} km` : null;
  const destOk = destination === "" || sameOrigin(destination, siteOrigin);
  const kw = useMemo(() => keywords.split("\n").map((k) => k.trim()).filter(Boolean), [keywords]);

  const payload = () => ({
    platform,
    name: name.trim(),
    objective,
    projectId,
    destinationUrl: destination.trim(),
    dailyBudgetPaise: toPaise(daily),
    spendCapPaise: toPaise(cap),
    currency: "INR",
    startsAt: startsAt ? fromIstInput(startsAt).toISOString() : null,
    endsAt: endsAt ? fromIstInput(endsAt).toISOString() : null,
    targeting: {
      locations: locs.map((l) => ({ city: l.city.trim(), state: l.state.trim(), radiusKm: platform === "META" && l.radiusKm ? Number(l.radiusKm) : null })),
      languages: [],
      keywords: platform === "GOOGLE" ? kw : [],
    },
    ads: ads.map((a) => ({ headline: a.headline.trim(), body: a.body.trim(), creativeId: a.creativeId })),
  });

  async function save() {
    setBusy(true);
    setError(null);
    setFields({});
    const r = await callApi<{ id: string }>(initial ? `/api/marketing/campaigns/${initial.id}` : "/api/marketing/campaigns", initial ? "PATCH" : "POST", payload());
    setBusy(false);
    if (!r.ok) {
      setFields(r.error.fields ?? {});
      setError(r.error.message + (r.error.fields ? " Fix the highlighted fields." : ""));
      if (r.error.fields) setStep(stepOf(Object.keys(r.error.fields)[0]!));
      return;
    }
    router.push(`/admin/marketing/campaigns/${r.data.id}`);
    router.refresh();
  }

  function stepOf(field: string) {
    if (field.startsWith("targeting")) return 2;
    if (field.startsWith("ads")) return 3;
    if (["destinationUrl", "dailyBudgetPaise", "spendCapPaise", "startsAt", "endsAt"].includes(field)) return 1;
    return 0;
  }

  const canNext = [
    () => name.trim().length > 0 && !!projectId,
    () => destOk && destination !== "" && Number(daily) >= 100 && Number(cap) >= Number(daily),
    () => locs.every((l) => l.city.trim() && l.state.trim() && (platform !== "META" || (Number(l.radiusKm) >= META_HOUSING_MIN_RADIUS_KM && Number(l.radiusKm) <= META_HOUSING_MAX_RADIUS_KM))) && (platform === "META" || kw.length > 0),
    () => ads.length > 0 && ads.every((a) => a.headline.trim() && a.body.trim()),
    () => true,
  ][step]!;

  const destHost = (() => {
    try {
      return new URL(destination).host;
    } catch {
      return "";
    }
  })();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (step < STEPS.length - 1) setStep(step + 1);
        else void save();
      }}
      className="space-y-6"
      noValidate
    >
      <ol className="flex flex-wrap gap-x-5 gap-y-1 border-b border-border pb-3 text-sm" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined} className={i === step ? "font-medium text-text" : "text-muted"}>
            {i + 1}. {s}
          </li>
        ))}
      </ol>

      {!canDraft && <Notice tone="warning">Your role cannot create campaigns (marketing:draft is required).</Notice>}
      <div aria-live="polite">{error && <Notice tone="danger">{error}</Notice>}</div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-5">
          {step === 0 && (
            <>
              <SelectField label="Platform" value={platform} onChange={(e) => { setPlatform(e.target.value as "META" | "GOOGLE"); if (e.target.value === "GOOGLE" && objective === "LEADS") setObjective("TRAFFIC"); }} disabled={!!initial}>
                <option value="META">Meta (Facebook and Instagram), housing ad category</option>
                <option value="GOOGLE">Google Ads, search</option>
              </SelectField>
              <SelectField label="Objective" value={objective} onChange={(e) => setObjective(e.target.value)} hint={platform === "GOOGLE" ? "Google search drafts support traffic and awareness. Leads come through the website form." : "Lead campaigns need a Meta instant form configured on the server."}>
                {Object.entries(CAMPAIGN_OBJECTIVES).filter(([k]) => platform === "META" || k !== "LEADS").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectField>
              <SelectField label="Published project" value={projectId} onChange={(e) => { setProjectId(e.target.value); const p = projects.find((x) => x.id === e.target.value); if (p) setDestination(`${siteOrigin}/projects/${p.slug}`); }} error={fields.projectId}>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.locality}</option>)}
              </SelectField>
              <Field label="Campaign name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required error={fields.name} />
            </>
          )}

          {step === 1 && (
            <>
              <Field label="Destination page" value={destination} onChange={(e) => setDestination(e.target.value)} required error={fields.destinationUrl ?? (!destOk ? `The destination must be a page on ${new URL(siteOrigin).host}.` : undefined)} hint="Tracking parameters are added automatically." />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Daily budget (₹)" type="number" min={100} step="1" inputMode="decimal" value={daily} onChange={(e) => setDaily(e.target.value)} required error={fields.dailyBudgetPaise} hint="At least ₹100." />
                <Field label="Total spend cap (₹)" type="number" min={100} step="1" inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} required error={fields.spendCapPaise ?? (cap && daily && Number(cap) < Number(daily) ? "The cap cannot be lower than the daily budget." : undefined)} hint="Delivery is paused automatically when reported spend reaches this amount." />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Start (IST, optional)" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} error={fields.startsAt} />
                <Field label="End (IST, optional)" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} error={fields.endsAt} />
              </div>
              <p className="text-sm text-muted">Currency: INR. Amounts are stored in paise.</p>
            </>
          )}

          {step === 2 && (
            <>
              <Notice tone="info">
                {platform === "META"
                  ? `Housing ads cannot target by age, gender, postcode or interests. Location is a city with a radius of ${radiusLimits}. No other audience fields are offered.`
                  : "Search campaigns target by location and keyword only."}
              </Notice>
              {locs.map((l, i) => (
                <fieldset key={i} className="space-y-3 border border-border p-4">
                  <legend className="px-1 text-sm font-medium">Location {i + 1}</legend>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="City" value={l.city} onChange={(e) => setLocs(locs.map((x, j) => (j === i ? { ...x, city: e.target.value } : x)))} required />
                    <Field label="State" value={l.state} onChange={(e) => setLocs(locs.map((x, j) => (j === i ? { ...x, state: e.target.value } : x)))} required />
                    {platform === "META" && (
                      <Field label="Radius (km)" type="number" min={META_HOUSING_MIN_RADIUS_KM} max={META_HOUSING_MAX_RADIUS_KM} value={l.radiusKm} onChange={(e) => setLocs(locs.map((x, j) => (j === i ? { ...x, radiusKm: e.target.value } : x)))} required error={fields[`targeting.locations.${i}.radiusKm`]} hint={radiusLimits ?? undefined} />
                    )}
                  </div>
                  {locs.length > 1 && <Button type="button" variant="ghost" size="sm" onClick={() => setLocs(locs.filter((_, j) => j !== i))}>Remove location</Button>}
                </fieldset>
              ))}
              {locs.length < 10 && <Button type="button" variant="outline" onClick={() => setLocs([...locs, { city: "", state: "", radiusKm: "30" }])}>Add location</Button>}
              {platform === "GOOGLE" && <TextArea label="Keywords (one per line)" value={keywords} onChange={(e) => setKeywords(e.target.value)} error={fields["targeting.keywords"]} hint="Phrase match. Use terms people would search for." />}
            </>
          )}

          {step === 3 && (
            <>
              {platform === "GOOGLE" && <p className="text-sm text-muted">A responsive search ad needs at least 3 headline and description pairs. Headlines up to 30 characters, descriptions up to 90.</p>}
              {ads.map((a, i) => (
                <fieldset key={i} className="space-y-3 border border-border p-4">
                  <legend className="px-1 text-sm font-medium">Ad {i + 1}</legend>
                  <Field label="Headline" value={a.headline} maxLength={platform === "GOOGLE" ? 30 : 40} onChange={(e) => setAds(ads.map((x, j) => (j === i ? { ...x, headline: e.target.value } : x)))} required error={fields[`ads.${i}.headline`]} />
                  <TextArea label={platform === "GOOGLE" ? "Description" : "Primary text"} value={a.body} maxLength={platform === "GOOGLE" ? 90 : 300} onChange={(e) => setAds(ads.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} error={fields[`ads.${i}.body`]} className="[&_textarea]:min-h-20" />
                  {ads.length > 1 && <Button type="button" variant="ghost" size="sm" onClick={() => setAds(ads.filter((_, j) => j !== i))}>Remove ad</Button>}
                </fieldset>
              ))}
              {ads.length < 6 && <Button type="button" variant="outline" onClick={() => setAds([...ads, { headline: "", body: "", creativeId: null }])}>Add ad</Button>}
              {fields.ads && <p role="alert" className="text-xs text-danger">{fields.ads}</p>}
            </>
          )}

          {step === 4 && (
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <Row k="Platform" v={platform === "META" ? "Meta (housing special ad category)" : "Google Ads search"} />
              <Row k="Objective" v={CAMPAIGN_OBJECTIVES[objective as keyof typeof CAMPAIGN_OBJECTIVES] ?? objective} />
              <Row k="Project" v={project ? `${project.name} (version ${project.versionNumber})` : "—"} />
              <Row k="Destination" v={destination} />
              <Row k="Daily budget" v={rupees(toPaise(daily || "0"))} />
              <Row k="Spend cap" v={rupees(toPaise(cap || "0"))} />
              <Row k="Schedule (IST)" v={`${startsAt ? startsAt.replace("T", " ") : "On activation"} to ${endsAt ? endsAt.replace("T", " ") : "no end date"}`} />
              <Row k="Locations" v={locs.map((l) => `${l.city}, ${l.state}${platform === "META" ? ` (${l.radiusKm} km)` : ""}`).join("; ")} />
              {platform === "GOOGLE" && <Row k="Keywords" v={kw.join(", ")} />}
              <Row k="Ads" v={`${ads.length}`} />
              <div className="sm:col-span-2"><Notice tone="info">Saving creates a draft here only. Nothing is created on the provider and no money is spent until the campaign is reviewed, approved, created as a paused draft, and then activated by a different person.</Notice></div>
            </dl>
          )}

          <div className="flex flex-wrap gap-2 border-t border-border pt-4">
            {step > 0 && <Button type="button" variant="outline" onClick={() => setStep(step - 1)} disabled={busy}>Back</Button>}
            <Button type="submit" disabled={busy || !canDraft || !canNext()}>{step < STEPS.length - 1 ? "Continue" : busy ? "Saving…" : initial ? "Save changes" : "Save draft"}</Button>
          </div>
        </div>

        <aside aria-label="Ad preview" className="space-y-3">
          <h2 className="text-xl">Preview</h2>
          {ads.slice(0, 3).map((a, i) => (
            <figure key={i} className="border border-border bg-surface p-4">
              {platform === "META" ? (
                <div className="space-y-2">
                  <p className="text-xs text-muted">Sponsored · Housing ad</p>
                  <p className="text-sm">{a.body || "Primary text appears here."}</p>
                  <div className="border border-border bg-surface-2 p-3">
                    <p className="text-xs uppercase tracking-wider text-muted">{destHost || "your-site"}</p>
                    <p className="font-medium">{a.headline || "Headline"}</p>
                  </div>
                </div>
              ) : (
                <div className="space-y-1">
                  <p className="text-xs"><span className="border border-text px-1 font-medium">Ad</span> <span className="text-muted">{destHost || "your-site"}</span></p>
                  <p className="text-lg text-info">{a.headline || "Headline"}</p>
                  <p className="text-sm">{a.body || "Description appears here."}</p>
                </div>
              )}
              <figcaption className="mt-2 text-xs text-muted">Text preview of ad {i + 1}. Layout varies by placement.</figcaption>
            </figure>
          ))}
        </aside>
      </div>
    </form>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="border-t border-border pt-2">
      <dt className="text-xs uppercase tracking-wider text-muted">{k}</dt>
      <dd className="mt-0.5 break-words">{v || "—"}</dd>
    </div>
  );
}
