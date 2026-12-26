"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { REQUEST_TYPES, REQUEST_TYPE_LABEL, type RequestType } from "@/features/privacy/schema";

const HINT: Record<RequestType, string> = {
  access: "We will send you a copy of the personal data we hold about you.",
  deletion: "We will remove your personal details from our records. Some consent and audit evidence must be kept by law.",
  optout: "We will stop phone, WhatsApp, SMS and email contact.",
};

export function PrivacyRequestForm() {
  const [type, setType] = useState<RequestType>("access");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    setErrors({});
    setFormError("");
    try {
      const res = await fetch("/api/public/privacy-requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, contact: String(fd.get("contact") ?? "").trim(), website: String(fd.get("website") ?? "") }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setDone(String(data.message ?? ""));
      else if (res.status === 422 && data?.error?.fields) {
        setErrors(data.error.fields as Record<string, string>);
        setFormError("Please correct the highlighted field.");
      } else if (res.status === 429) setFormError("Too many requests from this connection. Please wait a while and try again.");
      else setFormError("We could not submit your request. Please try again in a moment.");
    } catch {
      setFormError("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done !== null) {
    return (
      <div ref={doneRef} tabIndex={-1} role="status" className="border border-success bg-surface-2 p-6 outline-none">
        <h2 className="font-display text-3xl">Request received</h2>
        <p className="mt-2 max-w-prose">{done}</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">What would you like us to do?</legend>
        {REQUEST_TYPES.map((t) => (
          <label key={t} className="flex min-h-11 cursor-pointer items-start gap-3 border border-border-strong bg-surface p-3 has-[:checked]:border-burgundy">
            <input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t)} className="mt-1 size-4 accent-burgundy" />
            <span>
              <span className="block font-medium">{REQUEST_TYPE_LABEL[t]}</span>
              <span className="block text-sm text-muted">{HINT[t]}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <Field label="Phone number or email you used with us" name="contact" required autoComplete="off" error={errors.contact} hint="We use this only to find and answer your request." />
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Leave this field empty
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {formError && <Notice tone="danger">{formError}</Notice>}
      <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Submit request"}</Button>
    </form>
  );
}
