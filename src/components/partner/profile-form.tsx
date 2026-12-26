"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { api } from "./api";

type P = { contactName: string; phone: string; city: string | null; serviceRegions: string[]; companyName: string; reraNumber: string | null };

export function ProfileForm({ partner }: { partner: P }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setState(null);
    setFields({});
    const res = await api("/api/partner/profile", {
      method: "PATCH",
      body: {
        contactName: f.get("contactName"),
        phone: f.get("phone"),
        city: f.get("city"),
        serviceRegions: String(f.get("serviceRegions") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      },
    });
    setBusy(false);
    if (res.ok) {
      setState({ tone: "success", text: "Profile saved." });
      router.refresh();
    } else {
      setState({ tone: "danger", text: res.message });
      setFields(res.fields);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Company" value={partner.companyName} readOnly hint="Contact the team to change legal details." />
        <Field label="RERA registration" value={partner.reraNumber ?? ""} readOnly />
        <Field name="contactName" label="Contact person" required defaultValue={partner.contactName} error={fields.contactName} />
        <Field name="phone" label="Mobile number" type="tel" required defaultValue={partner.phone} error={fields.phone} />
        <Field name="city" label="City" required defaultValue={partner.city ?? ""} error={fields.city} />
      </div>
      <Field name="serviceRegions" label="Areas you serve" required defaultValue={partner.serviceRegions.join(", ")} hint="Separate with commas." error={fields.serviceRegions} />
      <Button type="submit" disabled={busy}>{busy ? "Saving..." : "Save profile"}</Button>
      {state && <Notice tone={state.tone}>{state.text}</Notice>}
    </form>
  );
}
