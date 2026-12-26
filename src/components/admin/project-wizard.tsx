"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, SelectField, TextArea } from "@/components/ui/field";
import { Badge, Notice } from "@/components/ui/status";
import { cn } from "@/lib/utils";
import { formatPaise } from "@/lib/format";
import { CONSTRUCTION_STATUSES, PROPERTY_TYPES } from "@/features/projects/schema";
import { validateDraft, type DraftInput } from "@/features/projects/draft";
import { callApi, fileUrl } from "./api";
import { UploadButton } from "./upload-button";

type Props = { projectId: string; initialDraft: DraftInput; initialUpdatedAt: string; builderName: string; slug: string | null };
type Cfg = DraftInput["configurations"][number];
type Media = DraftInput["media"][number];
type Doc = DraftInput["documents"][number];

const STEPS = [
  { id: "basics", label: "Basic details" },
  { id: "location", label: "Location" },
  { id: "regulatory", label: "Regulatory" },
  { id: "configurations", label: "Configurations" },
  { id: "amenities", label: "Amenities" },
  { id: "media", label: "Media" },
  { id: "documents", label: "Documents" },
  { id: "seo", label: "SEO and notes" },
  { id: "review", label: "Review" },
] as const;
type StepId = (typeof STEPS)[number]["id"];

const STEP_OF_PREFIX: [string, StepId][] = [
  ["location", "location"],
  ["regulatory", "regulatory"],
  ["pricing", "regulatory"],
  ["configurations", "configurations"],
  ["amenities", "amenities"],
  ["media", "media"],
  ["documents", "documents"],
  ["seo", "seo"],
  ["partnerTerms", "seo"],
  ["privateNotes", "seo"],
];
const stepOf = (path: string): StepId => STEP_OF_PREFIX.find(([p]) => path === p || path.startsWith(`${p}.`))?.[1] ?? "basics";

const MEDIA_KIND_OPTIONS = [
  { v: "PHOTO", l: "Photograph" },
  { v: "RENDER", l: "Architectural render" },
  { v: "ILLUSTRATION", l: "Illustration" },
  { v: "FLOOR_PLAN", l: "Floor plan" },
] as const;
const COMMON_AMENITIES = ["Clubhouse", "Swimming pool", "Gymnasium", "Children's play area", "Landscaped gardens", "24x7 security", "Power backup", "Covered parking", "Jogging track", "Indoor games"];
const label = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

const selectCls = "w-full min-h-11 px-3 bg-surface border border-border-strong rounded-[var(--radius)] text-[15px]";
const storeKey = (id: string) => `epc:project-draft:${id}`;

/** Numeric input that keeps its own text so partial entries ("12.") are not clobbered. */
function NumField({ label: lbl, value, onChange, error, hint, integer, min, max, className }: { label: string; value: number | null; onChange: (v: number | null) => void; error?: string; hint?: string; integer?: boolean; min?: number; max?: number; className?: string }) {
  const [text, setText] = useState(value === null ? "" : String(value));
  const parsed = text.trim() === "" ? null : Number(text);
  const invalid = parsed !== null && (!Number.isFinite(parsed) || (integer && !Number.isInteger(parsed)) || (min !== undefined && parsed < min) || (max !== undefined && parsed > max));
  return (
    <Field
      label={lbl}
      className={className}
      inputMode={integer ? "numeric" : "decimal"}
      value={text}
      hint={hint}
      error={error ?? (invalid ? "Enter a valid number" : undefined)}
      onChange={(e) => {
        setText(e.target.value);
        const n = e.target.value.trim() === "" ? null : Number(e.target.value);
        if (n === null || (Number.isFinite(n) && !(integer && !Number.isInteger(n)))) onChange(n);
      }}
    />
  );
}

function RupeesField({ label: lbl, paise, onChange, error }: { label: string; paise: number | null; onChange: (v: number | null) => void; error?: string }) {
  const [text, setText] = useState(paise === null ? "" : String(paise / 100));
  const rupees = text.trim() === "" ? null : Number(text.replace(/,/g, ""));
  const invalid = rupees !== null && (!Number.isFinite(rupees) || rupees < 0 || rupees > 100_000_000_000);
  return (
    <Field
      label={`${lbl} (₹)`}
      inputMode="decimal"
      value={text}
      hint={paise !== null ? `= ${formatPaise(paise)}` : "Amount in rupees"}
      error={error ?? (invalid ? "Enter an amount in rupees" : undefined)}
      onChange={(e) => {
        setText(e.target.value);
        const v = e.target.value.trim() === "" ? null : Number(e.target.value.replace(/,/g, ""));
        if (v === null) onChange(null);
        else if (Number.isFinite(v) && v >= 0 && v <= 100_000_000_000) onChange(Math.round(v * 100));
      }}
    />
  );
}

function Check({ label: lbl, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-5 accent-burgundy" />
      <span>
        <span className="font-medium">{lbl}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export function ProjectWizard({ projectId, initialDraft, initialUpdatedAt, builderName, slug }: Props) {
  const [draft, setDraft] = useState<DraftInput>(initialDraft);
  const [saved, setSaved] = useState<string>(() => JSON.stringify(initialDraft));
  const [updatedAt, setUpdatedAt] = useState(initialUpdatedAt);
  const [rev, setRev] = useState(0);
  const [step, setStep] = useState<StepId>("basics");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ tone: "success" | "danger" | "warning"; text: string; conflict?: boolean } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [local, setLocal] = useState<{ draft: DraftInput; savedAt: string; baseUpdatedAt: string } | null>(null);
  const [amenityText, setAmenityText] = useState("");
  const [docVisibility, setDocVisibility] = useState<Doc["visibility"]>("PUBLIC");
  const headingRef = useRef<HTMLHeadingElement>(null);

  const dirty = useMemo(() => JSON.stringify(draft) !== saved, [draft, saved]);
  const validation = useMemo(() => validateDraft(draft), [draft]);
  const patch = useCallback((p: Partial<DraftInput>) => setDraft((d) => ({ ...d, ...p })), []);

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const raw = localStorage.getItem(storeKey(projectId));
        if (!raw) return;
        const parsed = JSON.parse(raw) as { draft: DraftInput; savedAt: string; baseUpdatedAt: string };
        if (JSON.stringify(parsed.draft) !== JSON.stringify(initialDraft)) setLocal(parsed);
        else localStorage.removeItem(storeKey(projectId));
      } catch {
        /* storage unavailable or corrupt */
      }
    }, 0);
    return () => clearTimeout(t);
  }, [projectId, initialDraft]);

  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(storeKey(projectId), JSON.stringify({ draft, savedAt: new Date().toISOString(), baseUpdatedAt: updatedAt }));
      } catch {
        /* storage unavailable */
      }
    }, 800);
    return () => clearTimeout(t);
  }, [draft, dirty, projectId, updatedAt]);

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  async function save() {
    setSaving(true);
    setStatus(null);
    setErrors({});
    const configsChanged = JSON.stringify(draft.configurations) !== JSON.stringify((JSON.parse(saved) as DraftInput).configurations);
    const payload: DraftInput = configsChanged ? { ...draft, pricing: { ...draft.pricing, updatedAt: new Date().toISOString() } } : draft;
    const res = await callApi<{ updatedAt: string }>(`/api/admin/projects/${projectId}`, "PATCH", { draft: payload, expectedUpdatedAt: updatedAt });
    setSaving(false);
    if (res.ok) {
      setDraft(payload);
      setSaved(JSON.stringify(payload));
      setUpdatedAt(res.data.updatedAt);
      setStatus({ tone: "success", text: "Draft saved." });
      try {
        localStorage.removeItem(storeKey(projectId));
      } catch {
        /* storage unavailable */
      }
      return;
    }
    if (res.error.status === 409 && !res.error.fields) {
      setStatus({ tone: "danger", text: res.error.message, conflict: true });
      return;
    }
    setErrors(res.error.fields ?? {});
    const first = Object.keys(res.error.fields ?? {})[0];
    if (first) setStep(stepOf(first));
    setStatus({ tone: "danger", text: res.error.message });
  }

  async function loadLatest() {
    const res = await callApi<{ updatedAt: string; draft: DraftInput }>(`/api/admin/projects/${projectId}`, "GET");
    if (!res.ok) return setStatus({ tone: "danger", text: res.error.message });
    setDraft(res.data.draft);
    setSaved(JSON.stringify(res.data.draft));
    setUpdatedAt(res.data.updatedAt);
    setRev((r) => r + 1);
    setStatus({ tone: "success", text: "Loaded the latest saved version." });
  }

  function restoreLocal() {
    if (!local) return;
    setDraft(local.draft);
    setRev((r) => r + 1);
    setLocal(null);
    setStatus({ tone: "warning", text: "Restored from this browser. Press Save draft to keep these changes." });
  }
  function discardLocal() {
    try {
      localStorage.removeItem(storeKey(projectId));
    } catch {
      /* storage unavailable */
    }
    setLocal(null);
  }

  const idx = STEPS.findIndex((s) => s.id === step);
  const err = (p: string) => errors[p];
  const stepErrorCount = (id: StepId) => Object.keys(errors).filter((k) => stepOf(k) === id).length;

  const setCfg = (i: number, p: Partial<Cfg>) => patch({ configurations: draft.configurations.map((c, j) => (j === i ? { ...c, ...p } : c)) });
  const setMedia = (i: number, p: Partial<Media>) => patch({ media: draft.media.map((m, j) => (j === i ? { ...m, ...p } : m)) });
  const setDoc = (i: number, p: Partial<Doc>) => patch({ documents: draft.documents.map((d, j) => (j === i ? { ...d, ...p } : d)) });
  const move = <T,>(arr: T[], i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= arr.length) return arr;
    const next = [...arr];
    [next[i], next[j]] = [next[j]!, next[i]!];
    return next;
  };
  const addAmenity = (name: string) => {
    const n = name.trim();
    if (!n || draft.amenities.some((a) => a.toLowerCase() === n.toLowerCase()) || draft.amenities.length >= 80) return;
    patch({ amenities: [...draft.amenities, n.slice(0, 80)] });
    setAmenityText("");
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <nav aria-label="Project steps" className="lg:sticky lg:top-6 lg:self-start">
        <ol className="flex gap-1 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:pb-0">
          {STEPS.map((s, i) => {
            const n = stepErrorCount(s.id);
            return (
              <li key={s.id} className="shrink-0">
                <button
                  type="button"
                  onClick={() => setStep(s.id)}
                  aria-current={s.id === step ? "step" : undefined}
                  className={cn(
                    "flex min-h-11 w-full items-center gap-2 border-b-2 px-3 text-left text-sm lg:border-b-0 lg:border-l-2",
                    s.id === step ? "border-burgundy bg-surface font-medium" : "border-transparent text-muted hover:text-text",
                  )}
                >
                  <span className="tabular-nums text-xs text-muted">{i + 1}</span>
                  <span className="whitespace-nowrap">{s.label}</span>
                  {n > 0 && <span className="ml-auto text-xs text-danger" aria-label={`${n} problems`}>{n}</span>}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="min-w-0">
        {local && (
          <div className="mb-4">
            <Notice tone="warning">
              <p>
                Unsaved changes from {new Date(local.savedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} were found in this browser.
                {local.baseUpdatedAt !== initialUpdatedAt && " The project has been updated since then, so restoring may overwrite newer work."}
              </p>
              <div className="mt-2 flex gap-2">
                <Button type="button" size="sm" variant="outline" onClick={restoreLocal}>Restore them</Button>
                <Button type="button" size="sm" variant="ghost" onClick={discardLocal}>Discard</Button>
              </div>
            </Notice>
          </div>
        )}

        <section aria-labelledby="step-title" className="border border-border bg-surface p-5 sm:p-6">
          <h2 id="step-title" ref={headingRef} tabIndex={-1} className="mb-5 text-3xl outline-none">{STEPS[idx]!.label}</h2>
          <div key={`${step}-${rev}`} className="space-y-5">
            {step === "basics" && (
              <>
                <p className="text-sm text-muted">Builder: <strong className="font-medium text-text">{builderName}</strong></p>
                <Field label="Project name" required value={draft.name} onChange={(e) => patch({ name: e.target.value })} error={err("name")} maxLength={140} />
                <Field label="Tagline" value={draft.tagline} onChange={(e) => patch({ tagline: e.target.value })} error={err("tagline")} maxLength={200} />
                <TextArea label="Description" value={draft.description} onChange={(e) => patch({ description: e.target.value })} error={err("description")} maxLength={8000} rows={8} />
                <div className="grid gap-5 sm:grid-cols-2">
                  <SelectField label="Construction status" value={draft.constructionStatus} onChange={(e) => patch({ constructionStatus: e.target.value as DraftInput["constructionStatus"] })}>
                    {CONSTRUCTION_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
                  </SelectField>
                  <Field label="Possession month" type="month" value={draft.possessionDate ?? ""} onChange={(e) => patch({ possessionDate: e.target.value || null })} error={err("possessionDate")} />
                  <NumField label="Total area (acres)" value={draft.totalAreaAcres} onChange={(v) => patch({ totalAreaAcres: v })} error={err("totalAreaAcres")} min={0} />
                  <Field label="Public URL slug" value={draft.slug ?? ""} onChange={(e) => patch({ slug: e.target.value.trim() === "" ? null : e.target.value.toLowerCase() })} error={err("slug")} hint={`Applied when published. Current: /${slug ?? "—"}. Changing a live slug keeps the old link working.`} maxLength={80} />
                </div>
              </>
            )}

            {step === "location" && (
              <>
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label="City" required value={draft.location.city} onChange={(e) => patch({ location: { ...draft.location, city: e.target.value } })} error={err("location.city")} />
                  <Field label="Locality" required value={draft.location.locality} onChange={(e) => patch({ location: { ...draft.location, locality: e.target.value } })} error={err("location.locality")} />
                  <Field label="State" required value={draft.location.state} onChange={(e) => patch({ location: { ...draft.location, state: e.target.value } })} error={err("location.state")} />
                  <Field label="Pincode" inputMode="numeric" maxLength={6} value={draft.location.pincode ?? ""} onChange={(e) => patch({ location: { ...draft.location, pincode: e.target.value.trim() || null } })} error={err("location.pincode")} />
                </div>
                <Field label="Address line" value={draft.location.addressLine ?? ""} onChange={(e) => patch({ location: { ...draft.location, addressLine: e.target.value || null } })} error={err("location.addressLine")} />
                <div className="grid gap-5 sm:grid-cols-2">
                  <NumField label="Latitude" value={draft.location.latitude} onChange={(v) => patch({ location: { ...draft.location, latitude: v, coordsVerified: false } })} error={err("location.latitude")} min={-90} max={90} />
                  <NumField label="Longitude" value={draft.location.longitude} onChange={(v) => patch({ location: { ...draft.location, longitude: v, coordsVerified: false } })} error={err("location.longitude")} min={-180} max={180} />
                </div>
                {draft.location.latitude !== null && draft.location.longitude !== null && (
                  <p className="text-sm">
                    <a className="underline underline-offset-2" target="_blank" rel="noopener noreferrer" href={`https://www.openstreetmap.org/?mlat=${draft.location.latitude}&mlon=${draft.location.longitude}#map=16/${draft.location.latitude}/${draft.location.longitude}`}>
                      Check this point on a map (opens in a new tab)
                    </a>
                  </p>
                )}
                <Check
                  label="I have verified these coordinates on a map"
                  hint="Required before publishing. Editing the coordinates resets this."
                  checked={draft.location.coordsVerified}
                  onChange={(v) => patch({ location: { ...draft.location, coordsVerified: v } })}
                />
                <fieldset className="space-y-3">
                  <legend className="mb-1 text-sm font-medium">Nearby landmarks</legend>
                  {draft.location.landmarks.map((l, i) => (
                    <div key={i} className="grid grid-cols-[1fr_7rem_auto] items-end gap-3">
                      <Field label="Landmark" value={l.name} onChange={(e) => patch({ location: { ...draft.location, landmarks: draft.location.landmarks.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) } })} error={err(`location.landmarks.${i}.name`)} />
                      <NumField label="Km" value={l.distanceKm} min={0} onChange={(v) => patch({ location: { ...draft.location, landmarks: draft.location.landmarks.map((x, j) => (j === i ? { ...x, distanceKm: v ?? 0 } : x)) } })} />
                      <Button type="button" variant="ghost" size="sm" aria-label={`Remove landmark ${l.name || i + 1}`} onClick={() => patch({ location: { ...draft.location, landmarks: draft.location.landmarks.filter((_, j) => j !== i) } })}><Trash2 aria-hidden className="size-4" /></Button>
                    </div>
                  ))}
                  <Button type="button" variant="outline" size="sm" disabled={draft.location.landmarks.length >= 20} onClick={() => patch({ location: { ...draft.location, landmarks: [...draft.location.landmarks, { name: "", distanceKm: 0 }] } })}>
                    <Plus aria-hidden className="size-4" /> Add landmark
                  </Button>
                </fieldset>
              </>
            )}

            {step === "regulatory" && (
              <>
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label="RERA registration number" value={draft.regulatory.reraNumber ?? ""} onChange={(e) => patch({ regulatory: { ...draft.regulatory, reraNumber: e.target.value || null } })} error={err("regulatory.reraNumber")} maxLength={60} />
                  <Field label="RERA authority" value={draft.regulatory.reraAuthority ?? ""} onChange={(e) => patch({ regulatory: { ...draft.regulatory, reraAuthority: e.target.value || null } })} error={err("regulatory.reraAuthority")} hint="For example, the state RERA authority" maxLength={120} />
                </div>
                <div className="space-y-2 border border-border p-4">
                  <p className="text-sm font-medium">RERA certificate (internal evidence)</p>
                  {draft.regulatory.reraEvidenceKey ? (
                    <p className="flex flex-wrap items-center gap-3 text-sm">
                      <a href={fileUrl(draft.regulatory.reraEvidenceKey)} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">View file</a>
                      <button type="button" className="text-danger underline underline-offset-2" onClick={() => patch({ regulatory: { ...draft.regulatory, reraEvidenceKey: null } })}>Remove</button>
                    </p>
                  ) : (
                    <p className="text-sm text-muted">Not uploaded. Stored privately; never shown publicly.</p>
                  )}
                  <UploadButton purpose="rera-evidence" accept="application/pdf,image/png,image/jpeg,image/webp" label="Upload certificate" onUploaded={(r) => patch({ regulatory: { ...draft.regulatory, reraEvidenceKey: r.key } })} />
                </div>
                <TextArea label="Regulatory disclaimer (shown publicly)" value={draft.regulatory.disclaimer} onChange={(e) => patch({ regulatory: { ...draft.regulatory, disclaimer: e.target.value } })} error={err("regulatory.disclaimer")} maxLength={1500} />
                <TextArea label="Pricing disclaimer (shown publicly)" value={draft.pricing.disclaimer} onChange={(e) => patch({ pricing: { ...draft.pricing, disclaimer: e.target.value } })} error={err("pricing.disclaimer")} maxLength={600} />
              </>
            )}

            {step === "configurations" && (
              <>
                {draft.configurations.length === 0 && <p className="text-sm text-muted">No configurations yet. Add at least one to publish.</p>}
                {draft.configurations.map((c, i) => (
                  <fieldset key={i} className="space-y-4 border border-border p-4">
                    <legend className="px-1 text-sm font-medium">Configuration {i + 1}</legend>
                    <div className="grid gap-4 sm:grid-cols-3">
                      <SelectField label="Type" value={c.type} onChange={(e) => setCfg(i, { type: e.target.value as Cfg["type"] })}>
                        {PROPERTY_TYPES.map((t) => <option key={t} value={t}>{label(t)}</option>)}
                      </SelectField>
                      <Field label="Label" required value={c.label} placeholder="3 BHK Premium" onChange={(e) => setCfg(i, { label: e.target.value })} error={err(`configurations.${i}.label`)} maxLength={80} />
                      <NumField label="Bedrooms" integer min={0} max={12} value={c.bedrooms} onChange={(v) => setCfg(i, { bedrooms: v })} error={err(`configurations.${i}.bedrooms`)} />
                      <NumField label="Carpet area (sq ft)" integer min={1} value={c.carpetAreaSqft} onChange={(v) => setCfg(i, { carpetAreaSqft: v })} error={err(`configurations.${i}.carpetAreaSqft`)} />
                      <RupeesField label="Price from" paise={c.priceMinPaise} onChange={(v) => setCfg(i, { priceMinPaise: v })} error={err(`configurations.${i}.priceMinPaise`)} />
                      <RupeesField label="Price to" paise={c.priceMaxPaise} onChange={(v) => setCfg(i, { priceMaxPaise: v })} error={err(`configurations.${i}.priceMaxPaise`)} />
                    </div>
                    <Button type="button" variant="ghost" size="sm" onClick={() => patch({ configurations: draft.configurations.filter((_, j) => j !== i) })}><Trash2 aria-hidden className="size-4" /> Remove configuration</Button>
                  </fieldset>
                ))}
                <Button type="button" variant="outline" disabled={draft.configurations.length >= 40} onClick={() => patch({ configurations: [...draft.configurations, { type: "APARTMENT", bedrooms: null, label: "", carpetAreaSqft: null, priceMinPaise: null, priceMaxPaise: null }] })}>
                  <Plus aria-hidden className="size-4" /> Add configuration
                </Button>
              </>
            )}

            {step === "amenities" && (
              <>
                <form
                  className="flex items-end gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    addAmenity(amenityText);
                  }}
                >
                  <Field className="flex-1" label="Add amenity" value={amenityText} onChange={(e) => setAmenityText(e.target.value)} maxLength={80} />
                  <Button type="submit" variant="outline" disabled={!amenityText.trim()}>Add</Button>
                </form>
                <div>
                  <p className="mb-2 text-sm font-medium">Common amenities</p>
                  <div className="flex flex-wrap gap-2">
                    {COMMON_AMENITIES.filter((a) => !draft.amenities.some((x) => x.toLowerCase() === a.toLowerCase())).map((a) => (
                      <Button key={a} type="button" size="sm" variant="outline" onClick={() => addAmenity(a)}>+ {a}</Button>
                    ))}
                  </div>
                </div>
                <ul className="flex flex-wrap gap-2" aria-label="Selected amenities">
                  {draft.amenities.map((a) => (
                    <li key={a} className="inline-flex items-center gap-1 border border-border-strong bg-surface-2 pl-3 text-sm">
                      {a}
                      <button type="button" aria-label={`Remove ${a}`} className="grid size-9 place-items-center text-muted hover:text-danger" onClick={() => patch({ amenities: draft.amenities.filter((x) => x !== a) })}>×</button>
                    </li>
                  ))}
                  {draft.amenities.length === 0 && <li className="text-sm text-muted">None selected.</li>}
                </ul>
              </>
            )}

            {step === "media" && (
              <>
                <p className="text-sm text-muted">Label every image honestly: photograph, render or illustration. Each needs descriptive alt text, and exactly one must be the hero image.</p>
                <UploadButton
                  purpose="project-media"
                  accept="image/jpeg,image/png,image/webp"
                  label="Upload images"
                  multiple
                  disabled={draft.media.length >= 80}
                  onUploaded={(r) => setDraft((d) => ({ ...d, media: [...d.media, { storageKey: r.key, kind: "PHOTO", alt: "", isHero: d.media.length === 0 }] }))}
                />
                <ul className="space-y-4">
                  {draft.media.map((m, i) => (
                    <li key={`${m.storageKey}-${i}`} className="grid gap-4 border border-border p-4 sm:grid-cols-[9rem_1fr]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={fileUrl(m.storageKey)} alt="" className="aspect-[4/3] w-full bg-surface-2 object-cover" />
                      <div className="space-y-3">
                        <Field label="Alt text" required value={m.alt} onChange={(e) => setMedia(i, { alt: e.target.value })} error={err(`media.${i}.alt`)} hint="Describe what the image shows" maxLength={200} />
                        <div className="flex flex-wrap items-end gap-4">
                          <div className="min-w-44">
                            <label htmlFor={`kind-${i}`} className="mb-1.5 block text-sm font-medium">Kind</label>
                            <select id={`kind-${i}`} className={selectCls} value={m.kind} onChange={(e) => setMedia(i, { kind: e.target.value as Media["kind"] })}>
                              {MEDIA_KIND_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                            </select>
                          </div>
                          <label className="flex min-h-11 items-center gap-2 text-sm">
                            <input type="radio" name="hero" checked={m.isHero} onChange={() => patch({ media: draft.media.map((x, j) => ({ ...x, isHero: j === i })) })} className="size-5 accent-burgundy" />
                            Hero image
                          </label>
                          <div className="ml-auto flex">
                            <Button type="button" variant="ghost" size="sm" aria-label={`Move image ${i + 1} up`} disabled={i === 0} onClick={() => patch({ media: move(draft.media, i, -1) })}><ArrowUp aria-hidden className="size-4" /></Button>
                            <Button type="button" variant="ghost" size="sm" aria-label={`Move image ${i + 1} down`} disabled={i === draft.media.length - 1} onClick={() => patch({ media: move(draft.media, i, 1) })}><ArrowDown aria-hidden className="size-4" /></Button>
                            <Button type="button" variant="ghost" size="sm" aria-label={`Remove image ${i + 1}`} onClick={() => patch({ media: draft.media.filter((_, j) => j !== i) })}><Trash2 aria-hidden className="size-4" /></Button>
                          </div>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
                {draft.media.length === 0 && <p className="text-sm text-muted">No images yet.</p>}
              </>
            )}

            {step === "documents" && (
              <>
                <div className="flex flex-wrap items-end gap-4">
                  <div>
                    <label htmlFor="doc-vis" className="mb-1.5 block text-sm font-medium">Visibility for the next upload</label>
                    <select id="doc-vis" className={cn(selectCls, "w-56")} value={docVisibility} onChange={(e) => setDocVisibility(e.target.value as Doc["visibility"])}>
                      <option value="PUBLIC">Public</option>
                      <option value="PARTNER">Channel partners only</option>
                      <option value="INTERNAL">Internal only</option>
                    </select>
                  </div>
                  <UploadButton
                    purpose={docVisibility === "PUBLIC" ? "project-document-public" : "project-document-private"}
                    accept="application/pdf,image/png,image/jpeg,image/webp"
                    label="Upload document"
                    multiple
                    disabled={draft.documents.length >= 30}
                    onUploaded={(r, f) =>
                      setDraft((d) => ({ ...d, documents: [...d.documents, { title: f.name.replace(/\.[^.]+$/, "").slice(0, 120), storageKey: r.key, mimeType: r.mimeType, visibility: docVisibility }] }))
                    }
                  />
                </div>
                <p className="text-xs text-muted">Public documents are stored in the public bucket. Partner and internal files are private and served only to authorised staff.</p>
                <ul className="space-y-3">
                  {draft.documents.map((d, i) => {
                    const isPublicFile = d.storageKey.startsWith("public/");
                    return (
                      <li key={`${d.storageKey}-${i}`} className="grid gap-3 border border-border p-4 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
                        <Field label="Title" required value={d.title} onChange={(e) => setDoc(i, { title: e.target.value })} error={err(`documents.${i}.title`) ?? err(`documents.${i}.storageKey`)} maxLength={120} />
                        <div>
                          <label htmlFor={`vis-${i}`} className="mb-1.5 block text-sm font-medium">Visibility</label>
                          <select id={`vis-${i}`} className={selectCls} value={d.visibility} onChange={(e) => setDoc(i, { visibility: e.target.value as Doc["visibility"] })}>
                            <option value="PUBLIC" disabled={!isPublicFile}>Public</option>
                            <option value="PARTNER" disabled={isPublicFile}>Partners</option>
                            <option value="INTERNAL" disabled={isPublicFile}>Internal</option>
                          </select>
                        </div>
                        <Button type="button" variant="ghost" size="sm" aria-label={`Remove document ${d.title || i + 1}`} onClick={() => patch({ documents: draft.documents.filter((_, j) => j !== i) })}><Trash2 aria-hidden className="size-4" /></Button>
                      </li>
                    );
                  })}
                </ul>
                {draft.documents.length === 0 && <p className="text-sm text-muted">No documents yet. To change a file between public and private, remove it and upload again.</p>}
              </>
            )}

            {step === "seo" && (
              <>
                <Field label="SEO title" value={draft.seo.title} onChange={(e) => patch({ seo: { ...draft.seo, title: e.target.value } })} error={err("seo.title")} hint={`${draft.seo.title.length}/70`} maxLength={70} />
                <TextArea label="SEO description" value={draft.seo.description} onChange={(e) => patch({ seo: { ...draft.seo, description: e.target.value } })} error={err("seo.description")} hint={`${draft.seo.description.length}/170`} maxLength={170} rows={3} />
                <Check label="Hide from search engines (noindex)" checked={draft.seo.noindex} onChange={(v) => patch({ seo: { ...draft.seo, noindex: v } })} />
                <TextArea label="Partner terms (visible to approved partners only)" value={draft.partnerTerms} onChange={(e) => patch({ partnerTerms: e.target.value })} error={err("partnerTerms")} maxLength={4000} />
                <TextArea label="Internal notes (never shared)" value={draft.privateNotes} onChange={(e) => patch({ privateNotes: e.target.value })} error={err("privateNotes")} maxLength={4000} />
              </>
            )}

            {step === "review" && (
              <>
                {validation.valid && validation.blockers.length === 0 ? (
                  <Notice tone="success">All required content is complete.</Notice>
                ) : (
                  <div className="space-y-4" aria-live="polite">
                    {!validation.valid && (
                      <div>
                        <p className="mb-1 font-medium">Needs attention before submitting ({validation.issues.length})</p>
                        <ul className="space-y-1 text-sm">
                          {validation.issues.map((i) => (
                            <li key={`${i.path}-${i.message}`}>
                              <button type="button" className="text-left text-danger underline underline-offset-2" onClick={() => setStep(stepOf(i.path))}>
                                <span className="font-mono text-xs">{i.path || "project"}</span> — {i.message}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {validation.blockers.length > 0 && (
                      <div>
                        <p className="mb-1 font-medium">Publish blockers</p>
                        <ul className="list-disc space-y-1 pl-5 text-sm text-warning">{validation.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
                      </div>
                    )}
                  </div>
                )}
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <div><dt className="text-muted">Name</dt><dd>{draft.name}</dd></div>
                  <div><dt className="text-muted">Location</dt><dd>{[draft.location.locality, draft.location.city].filter(Boolean).join(", ") || "—"}</dd></div>
                  <div><dt className="text-muted">Configurations</dt><dd>{draft.configurations.length}</dd></div>
                  <div><dt className="text-muted">Images</dt><dd>{draft.media.length} {draft.media.some((m) => m.isHero) ? <Badge tone="success">Hero set</Badge> : <Badge tone="warning">No hero</Badge>}</dd></div>
                </dl>
                <p className="text-sm text-muted">Save your draft, then submit it for review from the project page. Reviewers can preview the public, partner and admin views.</p>
                <div className="flex flex-wrap gap-3">
                  <Link href={`/admin/projects/${projectId}/preview`} className={buttonClass({ variant: "outline" })}>Preview</Link>
                  <Link href={`/admin/projects/${projectId}`} className={buttonClass({ variant: "outline" })} onClick={(e) => { if (dirty && !window.confirm("You have unsaved changes. Leave without saving?")) e.preventDefault(); }}>Open project page</Link>
                </div>
              </>
            )}
          </div>
        </section>

        <div className="sticky bottom-0 z-10 mt-4 flex flex-wrap items-center gap-3 border border-border bg-surface/95 p-3 backdrop-blur-0">
          <Button type="button" variant="outline" disabled={idx === 0} onClick={() => setStep(STEPS[idx - 1]!.id)}>Back</Button>
          <Button type="button" variant="outline" disabled={idx === STEPS.length - 1} onClick={() => setStep(STEPS[idx + 1]!.id)}>Next</Button>
          <Button type="button" onClick={save} disabled={saving || !dirty}>{saving ? "Saving…" : "Save draft"}</Button>
          <p className="ml-auto text-sm" role="status" aria-live="polite">
            {status ? <span className={status.tone === "danger" ? "text-danger" : status.tone === "warning" ? "text-warning" : "text-success"}>{status.text}</span> : dirty ? <span className="text-warning">Unsaved changes. A copy is kept in this browser only; press Save draft to keep them.</span> : <span className="text-muted">All changes saved.</span>}
          </p>
        </div>
        {status?.conflict && (
          <div className="mt-3">
            <Notice tone="danger">
              <p>Your edits are still in this browser. Load the latest saved version to continue; you can restore your edits afterwards if needed.</p>
              <Button type="button" size="sm" variant="outline" className="mt-2" onClick={loadLatest}>Load latest version</Button>
            </Notice>
          </div>
        )}
      </div>
    </div>
  );
}
