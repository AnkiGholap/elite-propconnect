"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Badge, Notice } from "@/components/ui/status";
import { AGREEMENT } from "@/features/partners/agreement";
import { KYC_DOC_LABEL, KYC_DOC_TYPES, KYC_MAX_BYTES } from "@/features/partners/schema";
import { formatDateTimeIST } from "@/lib/format";
import type { getOwnPartner } from "@/server/services/partners";
import { api } from "./api";
import { Card } from "./ui";

type OwnPartner = Awaited<ReturnType<typeof getOwnPartner>>;

const KYC_TONE = { PENDING_SCAN: "warning", PENDING_REVIEW: "info", VERIFIED: "success", REJECTED: "danger" } as const;
const KYC_LABEL = { PENDING_SCAN: "Pending scan", PENDING_REVIEW: "Awaiting review", VERIFIED: "Verified", REJECTED: "Rejected" } as const;

export function KycList({ docs }: { docs: OwnPartner["kyc"] }) {
  if (docs.length === 0) return <p className="text-sm text-muted">No documents uploaded yet.</p>;
  return (
    <ul className="divide-y divide-border border border-border">
      {docs.map((d) => (
        <li key={d.id} className="flex items-center justify-between gap-3 p-3">
          <span>{KYC_DOC_LABEL[d.docType as keyof typeof KYC_DOC_LABEL] ?? d.docType}</span>
          <Badge tone={KYC_TONE[d.status]}>{KYC_LABEL[d.status]}</Badge>
        </li>
      ))}
    </ul>
  );
}

export function OnboardingPanel({ partner }: { partner: OwnPartner }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string; section: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const done = (section: string, text: string) => {
    setMsg({ tone: "success", text, section });
    router.refresh();
  };
  const fail = (section: string, text: string, fields: Record<string, string> = {}) => {
    setMsg({ tone: "danger", text, section });
    setErrors(fields);
  };
  const note = (section: string) => (msg?.section === section ? <div className="mt-3"><Notice tone={msg.tone}>{msg.text}</Notice></div> : null);

  async function saveProfile(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy("profile");
    setErrors({});
    const res = await api("/api/partner/profile", {
      method: "PATCH",
      body: {
        companyName: f.get("companyName"),
        contactName: f.get("contactName"),
        phone: f.get("phone"),
        city: f.get("city"),
        reraNumber: f.get("reraNumber") ?? "",
        serviceRegions: String(f.get("serviceRegions") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      },
    });
    setBusy(null);
    res.ok ? done("profile", "Business details saved.") : fail("profile", res.message, res.fields);
  }

  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const file = f.get("file");
    if (!(file instanceof File) || file.size === 0) return fail("kyc", "Choose a file to upload.", { file: "Choose a file" });
    if (file.size > KYC_MAX_BYTES) return fail("kyc", "The file is larger than 5 MB.", { file: "Maximum size is 5 MB" });
    setBusy("kyc");
    setErrors({});
    const res = await api<{ status: string }>("/api/partner/kyc", { form: f });
    setBusy(null);
    if (res.ok) {
      form.reset();
      done("kyc", res.data.status === "PENDING_SCAN" ? "Uploaded. It stays pending until a malware scan can run." : "Uploaded and scanned.");
    } else fail("kyc", res.message, res.fields);
  }

  async function removeDoc(id: string) {
    setBusy(id);
    const res = await api(`/api/partner/kyc/${id}`, { method: "DELETE" });
    setBusy(null);
    res.ok ? done("kyc", "Document removed.") : fail("kyc", res.message);
  }

  async function accept() {
    setBusy("agreement");
    const res = await api("/api/partner/agreement", { body: { version: AGREEMENT.version, accept: true } });
    setBusy(null);
    res.ok ? done("agreement", "Agreement accepted.") : fail("agreement", res.message);
  }

  async function submit() {
    setBusy("submit");
    setErrors({});
    const res = await api("/api/partner/submit", { method: "POST" });
    setBusy(null);
    res.ok ? done("submit", "Application submitted for review.") : fail("submit", res.message, res.fields);
  }

  const hasKyc = partner.kyc.some((d) => d.status !== "REJECTED");
  const steps = [
    { label: "Business details", ok: true },
    { label: "KYC documents", ok: hasKyc },
    { label: "Agreement", ok: partner.agreementAccepted },
  ];

  return (
    <div className="space-y-6">
      {partner.status === "CHANGES_REQUESTED" && partner.reviewNote && (
        <Notice tone="warning">
          <strong className="block">Changes requested</strong>
          {partner.reviewNote}
        </Notice>
      )}
      <ol className="grid gap-2 sm:grid-cols-3" aria-label="Application progress">
        {steps.map((s, i) => (
          <li key={s.label} className="flex items-center gap-3 border border-border bg-surface p-3 text-sm">
            <span aria-hidden className={`grid size-6 place-items-center rounded-full text-xs ${s.ok ? "bg-success text-white" : "border border-border-strong"}`}>{s.ok ? "✓" : i + 1}</span>
            <span>{s.label}</span>
            <span className="sr-only">{s.ok ? "complete" : "to do"}</span>
          </li>
        ))}
      </ol>

      <Card title="Business details" id="profile">
        <form onSubmit={saveProfile} className="space-y-4" noValidate>
          <Field name="companyName" label="Company or trading name" required defaultValue={partner.companyName} error={errors.companyName} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field name="contactName" label="Contact person" required defaultValue={partner.contactName} error={errors.contactName} />
            <Field name="phone" label="Mobile number" type="tel" required defaultValue={partner.phone} error={errors.phone} />
            <Field name="city" label="City" required defaultValue={partner.city ?? ""} error={errors.city} />
            <Field name="reraNumber" label="RERA agent registration" defaultValue={partner.reraNumber ?? ""} error={errors.reraNumber} />
          </div>
          <Field name="serviceRegions" label="Areas you serve" required defaultValue={partner.serviceRegions.join(", ")} hint="Separate with commas." error={errors.serviceRegions} />
          <Button type="submit" variant="outline" disabled={busy === "profile"}>{busy === "profile" ? "Saving..." : "Save details"}</Button>
          {note("profile")}
        </form>
      </Card>

      <Card title="KYC documents" id="kyc">
        {partner.scanner.state !== "configured" && (
          <div className="mb-4">
            <Notice tone="warning">Malware scanning is not configured yet. Uploaded files are stored privately and stay &ldquo;Pending scan&rdquo;; they cannot be verified until a scan runs.</Notice>
          </div>
        )}
        <KycList docs={partner.kyc} />
        {partner.kyc.some((d) => d.status !== "VERIFIED") && (
          <ul className="mt-2 flex flex-wrap gap-2">
            {partner.kyc.filter((d) => d.status !== "VERIFIED").map((d) => (
              <li key={d.id}>
                <Button type="button" size="sm" variant="ghost" disabled={busy === d.id} onClick={() => removeDoc(d.id)}>
                  Remove {KYC_DOC_LABEL[d.docType as keyof typeof KYC_DOC_LABEL] ?? d.docType}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={upload} className="mt-5 grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" noValidate>
          <SelectField name="docType" label="Document type" defaultValue="PAN">
            {KYC_DOC_TYPES.map((t) => <option key={t} value={t}>{KYC_DOC_LABEL[t]}</option>)}
          </SelectField>
          <Field name="file" type="file" label="File" accept="application/pdf,image/jpeg,image/png,image/webp" hint="PDF, JPG, PNG or WebP, up to 5 MB." error={errors.file} />
          <Button type="submit" disabled={busy === "kyc"}>{busy === "kyc" ? "Uploading..." : "Upload"}</Button>
        </form>
        {note("kyc")}
      </Card>

      <Card title="Partner agreement" id="agreement">
        <p className="font-medium">{AGREEMENT.title}</p>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm">
          {AGREEMENT.points.map((p) => <li key={p}>{p}</li>)}
        </ul>
        <p className="mt-3 text-xs text-muted">Version {AGREEMENT.version}. Final wording is subject to legal review.</p>
        {partner.agreementAccepted ? (
          <p className="mt-4 text-sm text-success">Accepted on {formatDateTimeIST(partner.agreements.find((a) => a.version === AGREEMENT.version)!.acceptedAt)}.</p>
        ) : (
          <div className="mt-4">
            <Button type="button" onClick={accept} disabled={busy === "agreement"}>{busy === "agreement" ? "Recording..." : "I accept this agreement"}</Button>
          </div>
        )}
        {note("agreement")}
      </Card>

      <Card title="Submit for review" id="submit">
        <p className="text-sm text-muted">Our team reviews applications manually. You will be notified here when there is a decision.</p>
        {Object.keys(errors).length > 0 && msg?.section === "submit" && (
          <ul className="mt-3 list-disc pl-5 text-sm text-danger">{Object.values(errors).map((e) => <li key={e}>{e}</li>)}</ul>
        )}
        <div className="mt-4">
          <Button type="button" onClick={submit} disabled={busy === "submit" || !steps.every((s) => s.ok)}>{busy === "submit" ? "Submitting..." : "Submit application"}</Button>
          {!steps.every((s) => s.ok) && <p className="mt-2 text-xs text-muted">Complete the steps above to enable submission.</p>}
        </div>
        {note("submit")}
      </Card>
    </div>
  );
}
