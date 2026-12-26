"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { PARTNER_CONSENT_TEXT } from "@/features/partners/agreement";
import { api } from "./api";

export function RegisterForm({ defaultName, defaultPhone }: { defaultName: string; defaultPhone: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    setFields({});
    const res = await api("/api/partners/register", {
      body: {
        companyName: f.get("companyName"),
        contactName: f.get("contactName"),
        phone: f.get("phone"),
        city: f.get("city"),
        serviceRegions: String(f.get("serviceRegions") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
        reraNumber: f.get("reraNumber") ?? "",
        consent: f.get("consent") === "on",
      },
    });
    setBusy(false);
    if (res.ok) {
      router.replace("/partner");
      router.refresh();
      return;
    }
    setError(res.message);
    setFields(res.fields);
    if (res.status === 409) router.replace("/partner");
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-describedby={error ? "register-error" : undefined}>
      {error && (
        <div id="register-error">
          <Notice tone="danger">{error}</Notice>
        </div>
      )}
      <Field name="companyName" label="Company or trading name" required autoComplete="organization" error={fields.companyName} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field name="contactName" label="Contact person" required autoComplete="name" defaultValue={defaultName} error={fields.contactName} />
        <Field name="phone" label="Mobile number" required type="tel" inputMode="tel" autoComplete="tel" defaultValue={defaultPhone} hint="Indian mobile numbers need no country code." error={fields.phone} />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field name="city" label="City" required autoComplete="address-level2" error={fields.city} />
        <Field name="reraNumber" label="RERA agent registration (optional)" error={fields.reraNumber} />
      </div>
      <Field name="serviceRegions" label="Areas you serve" required hint="Separate with commas, for example Powai, Thane, Navi Mumbai." error={fields.serviceRegions} />
      <div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" name="consent" required aria-invalid={!!fields.consent} className="mt-1 size-5 accent-burgundy" />
          <span>{PARTNER_CONSENT_TEXT}</span>
        </label>
        {fields.consent && (
          <p role="alert" className="mt-1 text-xs text-danger">
            {fields.consent}
          </p>
        )}
        <p className="mt-2 text-xs text-muted">Terms and privacy wording is a draft pending legal review.</p>
      </div>
      <Button type="submit" disabled={busy} size="lg">
        {busy ? "Creating your application..." : "Start application"}
      </Button>
    </form>
  );
}
