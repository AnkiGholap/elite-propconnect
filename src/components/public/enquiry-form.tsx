"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { readAttribution } from "@/features/public/attribution-client";
import { CONSENT_TEXT, PRIVACY_NOTICE_VERSION } from "@/features/public/privacy";
import { formatDateTimeIST } from "@/lib/format";

type Mode = "enquiry" | "visit";
type Errors = Record<string, string>;

export function EnquiryForm({
  mode,
  projectSlug,
  projectName,
  projects,
  onSuccess,
}: {
  mode: Mode;
  projectSlug?: string;
  projectName?: string;
  projects?: { slug: string; name: string }[];
  onSuccess?: () => void;
}) {
  const uid = useId();
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ name: string; reference: string; expiresAt: string } | null>(null);
  const successRef = useRef<HTMLDivElement>(null);
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    if (done) successRef.current?.focus();
  }, [done]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const text = (k: string) => String(fd.get(k) ?? "").trim();
    const payload: Record<string, unknown> = {
      name: text("name"),
      phone: text("phone"),
      email: text("email"),
      message: text("message"),
      projectSlug: projectSlug ?? text("projectSlug"),
      consent: fd.get("consent") === "on",
      privacyVersion: PRIVACY_NOTICE_VERSION,
      website: text("website"),
      attribution: readAttribution(),
    };
    if (mode === "visit") {
      payload.preferredDate = text("preferredDate");
      payload.preferredSlot = text("preferredSlot");
    }
    setBusy(true);
    setErrors({});
    setFormError("");
    try {
      const res = await fetch(mode === "visit" ? "/api/public/site-visit-requests" : "/api/public/enquiries", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setDone({ name: text("name").split(/\s+/)[0] ?? "", reference: data.reference, expiresAt: data.expiresAt });
        onSuccess?.();
      } else if (res.status === 422 && data?.error?.fields) {
        setErrors(data.error.fields as Errors);
        setFormError("Please correct the highlighted fields.");
      } else if (res.status === 429) {
        setFormError("Too many submissions from this connection. Please wait a little and try again.");
      } else {
        setFormError("We could not send your request. Please try again in a moment.");
      }
    } catch {
      setFormError("Network problem. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div ref={successRef} tabIndex={-1} role="status" className="space-y-3 border border-success bg-surface-2 p-5 outline-none">
        <p className="font-display text-2xl text-success">Thank you, {done.name}.</p>
        <p className="text-sm">
          {mode === "visit" ? "Your site visit request has been received. Our team will contact you to confirm a time." : "Your enquiry has been received. Our team will get back to you."}
        </p>
        <p className="text-sm">
          Reference <span className="font-mono break-all">{done.reference}</span>
          <br />
          <span className="text-muted">Keep this private. It expires on {formatDateTimeIST(done.expiresAt)}.</span>
        </p>
      </div>
    );
  }

  const title = mode === "visit" ? "Book a site visit" : "Enquire about this project";
  return (
    <form onSubmit={submit} noValidate aria-label={title} className="space-y-4">
      {formError && (
        <div role="alert">
          <Notice tone="danger">{formError}</Notice>
        </div>
      )}
      {projects && !projectSlug && (
        <SelectField label={mode === "visit" ? "Project" : "Project of interest (optional)"} name="projectSlug" error={errors.projectSlug} defaultValue="">
          <option value="">{mode === "visit" ? "Select a project" : "Not sure yet"}</option>
          {projects.map((p) => (
            <option key={p.slug} value={p.slug}>
              {p.name}
            </option>
          ))}
        </SelectField>
      )}
      {projectName && <p className="text-sm text-muted">Regarding <strong className="font-medium text-text">{projectName}</strong></p>}
      <Field label="Full name" name="name" autoComplete="name" required maxLength={100} error={errors.name} />
      <Field label="Phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} error={errors.phone} hint="10-digit mobile or with country code" />
      <Field label="Email" name="email" type="email" autoComplete="email" maxLength={254} error={errors.email} hint="Phone or email is required" />
      {mode === "visit" && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Preferred date" name="preferredDate" type="date" min={today} required error={errors.preferredDate} />
          <SelectField label="Time of day" name="preferredSlot" defaultValue="MORNING" error={errors.preferredSlot}>
            <option value="MORNING">Morning</option>
            <option value="AFTERNOON">Afternoon</option>
            <option value="EVENING">Evening</option>
          </SelectField>
        </div>
      )}
      <TextArea label="Message (optional)" name="message" maxLength={1000} error={errors.message} />
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Leave this field empty
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <div className="space-y-1.5">
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" name="consent" aria-describedby={`${uid}-consent`} aria-invalid={!!errors.consent} className="mt-1 size-5 shrink-0 accent-[var(--burgundy)]" />
          <span id={`${uid}-consent`}>
            {CONSENT_TEXT} <Link href="/privacy" className="underline underline-offset-2" target="_blank">Privacy Notice</Link>
          </span>
        </label>
        {errors.consent && <p role="alert" className="text-xs text-danger">{errors.consent}</p>}
        {errors.privacyVersion && <p role="alert" className="text-xs text-danger">{errors.privacyVersion}</p>}
      </div>
      <Button type="submit" disabled={busy} className="w-full">
        {busy ? "Sending…" : mode === "visit" ? "Request site visit" : "Send enquiry"}
      </Button>
    </form>
  );
}
