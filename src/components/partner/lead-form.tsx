"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, SelectField, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { LEAD_CONSENT_TEXT, LEAD_CONSENT_VERSION, TIMELINES, TIMELINE_LABEL } from "@/features/crm/schema";
import { api } from "./api";

type ProjectOption = { id: string; name: string; locality: string; city: string };
const PROPERTY_TYPES = ["APARTMENT", "VILLA", "PENTHOUSE", "PLOT", "COMMERCIAL", "TOWNSHIP"] as const;
const BHK = [1, 2, 3, 4, 5];

const lakhsToPaise = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return String(v ?? "").trim() === "" || !Number.isFinite(n) || n < 0 ? null : Math.round(n * 100_000 * 100);
};

export function LeadForm({ projects, defaultProjectId }: { projects: ProjectOption[]; defaultProjectId?: string }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [duplicate, setDuplicate] = useState<{ message: string; phone: string; email: string } | null>(null);
  const [disputeState, setDisputeState] = useState<"idle" | "sending" | "sent" | "failed">("idle");

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    setFields({});
    setDuplicate(null);
    setDisputeState("idle");
    const res = await api<{ outcome: string; leadId?: string }>("/api/partner/leads", {
      body: {
        name: f.get("name"),
        phone: f.get("phone") ?? "",
        email: f.get("email") ?? "",
        projectIds: f.getAll("projectIds").map(String),
        preferences: {
          budgetMinPaise: lakhsToPaise(f.get("budgetMin")),
          budgetMaxPaise: lakhsToPaise(f.get("budgetMax")),
          bedrooms: f.getAll("bedrooms").map(Number),
          propertyTypes: f.getAll("propertyTypes").map(String),
          locality: f.get("locality") ?? "",
          timeline: f.get("timeline") || null,
        },
        notes: f.get("notes") ?? "",
        consent: f.get("consent") === "on",
        consentTextVersion: LEAD_CONSENT_VERSION,
      },
    });
    setBusy(false);
    if (res.ok && res.data.leadId) {
      router.push(`/partner/leads/${res.data.leadId}`);
      router.refresh();
      return;
    }
    if (!res.ok && res.status === 409 && (res.data as { outcome?: string } | null)?.outcome === "duplicate") {
      setDuplicate({ message: (res.data as { message: string }).message, phone: String(f.get("phone") ?? ""), email: String(f.get("email") ?? "") });
      return;
    }
    if (!res.ok) {
      setError(res.message);
      setFields(res.fields);
    }
  }

  async function requestReview() {
    if (!duplicate) return;
    setDisputeState("sending");
    const res = await api("/api/partner/leads/dispute", { body: { phone: duplicate.phone, email: duplicate.email, note: new FormData(formRef.current!).get("notes") ?? "" } });
    setDisputeState(res.ok ? "sent" : "failed");
  }

  const err = (k: string) => fields[k] ?? fields[`preferences.${k}`];

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-8">
      {error && <Notice tone="danger">{error}</Notice>}
      {duplicate && (
        <div role="alert" className="space-y-3 border border-warning/40 bg-[#fbf0d9] p-5 text-warning">
          <p className="font-medium">Lead not created</p>
          <p className="text-sm">{duplicate.message}</p>
          {disputeState === "sent" ? (
            <p className="text-sm">Request sent. The sales team will review and notify you.</p>
          ) : (
            <Button type="button" variant="outline" onClick={requestReview} disabled={disputeState === "sending"}>
              {disputeState === "sending" ? "Sending..." : "Request a review"}
            </Button>
          )}
          {disputeState === "failed" && <p className="text-sm">Could not send the request. Try again.</p>}
        </div>
      )}

      <fieldset className="space-y-4">
        <legend className="mb-2 font-display text-2xl">Contact</legend>
        <Field name="name" label="Full name" required autoComplete="off" error={err("name")} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field name="phone" label="Mobile number" type="tel" inputMode="tel" autoComplete="off" hint="Phone or email is required." error={err("phone")} />
          <Field name="email" label="Email" type="email" autoComplete="off" error={err("email")} />
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="mb-2 font-display text-2xl">Preferences</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field name="budgetMin" label="Budget from (lakhs)" type="number" min={0} step="any" inputMode="decimal" error={err("budgetMinPaise")} />
          <Field name="budgetMax" label="Budget up to (lakhs)" type="number" min={0} step="any" inputMode="decimal" error={err("budgetMaxPaise")} />
        </div>
        <div>
          <p className="mb-1.5 text-sm font-medium">Bedrooms</p>
          <div className="flex flex-wrap gap-2">
            {BHK.map((b) => (
              <label key={b} className="flex min-h-11 cursor-pointer items-center gap-2 border border-border-strong px-3 text-sm has-[:checked]:border-burgundy has-[:checked]:bg-surface-2">
                <input type="checkbox" name="bedrooms" value={b} className="size-4 accent-burgundy" /> {b} BHK
              </label>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-medium">Property type</p>
          <div className="flex flex-wrap gap-2">
            {PROPERTY_TYPES.map((t) => (
              <label key={t} className="flex min-h-11 cursor-pointer items-center gap-2 border border-border-strong px-3 text-sm has-[:checked]:border-burgundy has-[:checked]:bg-surface-2">
                <input type="checkbox" name="propertyTypes" value={t} className="size-4 accent-burgundy" /> {t.charAt(0) + t.slice(1).toLowerCase()}
              </label>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field name="locality" label="Preferred locality" error={err("locality")} />
          <SelectField name="timeline" label="Purchase timeline" defaultValue="">
            <option value="">Not sure</option>
            {TIMELINES.map((t) => <option key={t} value={t}>{TIMELINE_LABEL[t]}</option>)}
          </SelectField>
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-2 font-display text-2xl">Projects of interest</legend>
        {projects.length === 0 ? (
          <p className="text-sm text-muted">No published projects are available yet. You can still register the lead without one.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {projects.map((p) => (
              <label key={p.id} className="flex min-h-11 cursor-pointer items-start gap-3 border border-border-strong p-3 text-sm has-[:checked]:border-burgundy has-[:checked]:bg-surface-2">
                <input type="checkbox" name="projectIds" value={p.id} defaultChecked={p.id === defaultProjectId} className="mt-0.5 size-4 accent-burgundy" />
                <span>{p.name}<span className="block text-xs text-muted">{p.locality}, {p.city}</span></span>
              </label>
            ))}
          </div>
        )}
        {fields.projectIds && <p role="alert" className="text-xs text-danger">{fields.projectIds}</p>}
        <p className="text-xs text-muted">Choose up to five.</p>
      </fieldset>

      <TextArea name="notes" label="Notes for the sales team (optional)" maxLength={1000} />

      <div className="border border-border bg-surface p-4">
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" name="consent" required aria-invalid={!!fields.consent} className="mt-1 size-5 shrink-0 accent-burgundy" />
          <span>{LEAD_CONSENT_TEXT}</span>
        </label>
        {fields.consent && <p role="alert" className="mt-2 text-xs text-danger">{fields.consent}</p>}
        <p className="mt-2 text-xs text-muted">Consent text version {LEAD_CONSENT_VERSION}. The consent is recorded with the time of registration.</p>
      </div>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="lg" disabled={busy}>{busy ? "Registering..." : "Register lead"}</Button>
        <Link href="/partner/leads" className={buttonClass({ variant: "outline", size: "lg" })}>Cancel</Link>
      </div>
    </form>
  );
}
