"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { callApi } from "./api";
import { UploadButton } from "./upload-button";

type Contact = { id: string; name: string; role: string | null; email: string | null; phone: string | null };
export type BuilderFormValue = {
  id?: string;
  name: string;
  description: string;
  website: string;
  reraNumber: string;
  logoKey: string | null;
  authorizationEvidenceKey: string | null;
  active?: boolean;
  contacts?: Contact[];
};

const EMPTY: BuilderFormValue = { name: "", description: "", website: "", reraNumber: "", logoKey: null, authorizationEvidenceKey: null };

export function BuilderForm({ initial = EMPTY, canWrite }: { initial?: BuilderFormValue; canWrite: boolean }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const isNew = !initial.id;
  const set = <K extends keyof BuilderFormValue>(k: K, val: BuilderFormValue[K]) => setV((p) => ({ ...p, [k]: val }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setFields({});
    const body = { name: v.name, description: v.description, website: v.website, reraNumber: v.reraNumber, logoKey: v.logoKey, authorizationEvidenceKey: v.authorizationEvidenceKey };
    const res = isNew ? await callApi<{ id: string }>("/api/admin/builders", "POST", body) : await callApi(`/api/admin/builders/${initial.id}`, "PATCH", body);
    setBusy(false);
    if (!res.ok) {
      setFields(res.error.fields ?? {});
      setMsg({ tone: "danger", text: res.error.message });
      return;
    }
    if (isNew) router.push(`/admin/builders/${(res.data as { id: string }).id}`);
    else {
      setMsg({ tone: "success", text: "Builder saved." });
      router.refresh();
    }
  }

  async function toggleActive() {
    if (!initial.id) return;
    setBusy(true);
    const res = await callApi(`/api/admin/builders/${initial.id}/active`, "POST", { active: !initial.active });
    setBusy(false);
    if (!res.ok) return setMsg({ tone: "danger", text: res.error.message });
    router.refresh();
  }

  return (
    <form onSubmit={save} className="space-y-5" noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Builder name" required value={v.name} onChange={(e) => set("name", e.target.value)} error={fields.name} disabled={!canWrite} maxLength={140} />
        <Field label="RERA registration (company)" value={v.reraNumber} onChange={(e) => set("reraNumber", e.target.value)} error={fields.reraNumber} disabled={!canWrite} maxLength={60} />
        <Field label="Website" type="url" inputMode="url" placeholder="https://" value={v.website} onChange={(e) => set("website", e.target.value)} error={fields.website} disabled={!canWrite} />
      </div>
      <TextArea label="About" value={v.description} onChange={(e) => set("description", e.target.value)} error={fields.description} disabled={!canWrite} maxLength={2000} />

      <div className="grid gap-5 sm:grid-cols-2">
        <FileSlot
          title="Logo"
          hint="PNG, JPG or WebP, up to 2 MB. Shown publicly."
          fileKey={v.logoKey}
          purpose="builder-logo"
          accept="image/png,image/jpeg,image/webp"
          disabled={!canWrite}
          onChange={(k) => set("logoKey", k)}
        />
        <FileSlot
          title="Authorization evidence"
          hint="Signed authorization or mandate letter (PDF or image). Stored privately."
          fileKey={v.authorizationEvidenceKey}
          purpose="builder-evidence"
          accept="application/pdf,image/png,image/jpeg,image/webp"
          disabled={!canWrite}
          onChange={(k) => set("authorizationEvidenceKey", k)}
          href={v.authorizationEvidenceKey ? `/api/uploads/${v.authorizationEvidenceKey}` : undefined}
        />
      </div>

      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {canWrite && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : isNew ? "Create builder" : "Save changes"}</Button>
          {!isNew && (
            <Button type="button" variant={initial.active ? "outline" : "primary"} onClick={toggleActive} disabled={busy}>
              {initial.active ? "Deactivate builder" : "Activate builder"}
            </Button>
          )}
          <Link href="/admin/builders" className={buttonClass({ variant: "ghost" })}>Cancel</Link>
        </div>
      )}
    </form>
  );
}

function FileSlot({ title, hint, fileKey, purpose, accept, disabled, onChange, href }: { title: string; hint: string; fileKey: string | null; purpose: string; accept: string; disabled: boolean; onChange: (k: string | null) => void; href?: string }) {
  return (
    <div className="space-y-2 border border-border p-4">
      <p className="text-sm font-medium">{title}</p>
      <p className="text-xs text-muted">{hint}</p>
      {fileKey ? (
        <p className="flex flex-wrap items-center gap-3 text-sm">
          {href ? <a href={href} className="underline underline-offset-2" target="_blank" rel="noopener noreferrer">View file</a> : <span>Uploaded</span>}
          {!disabled && <button type="button" onClick={() => onChange(null)} className="text-danger underline underline-offset-2">Remove</button>}
        </p>
      ) : (
        <p className="text-sm text-muted">No file uploaded.</p>
      )}
      {!disabled && <UploadButton purpose={purpose} accept={accept} label={fileKey ? "Replace file" : "Upload file"} onUploaded={(r) => onChange(r.key)} />}
    </div>
  );
}

export function ContactsPanel({ builderId, contacts, canWrite }: { builderId: string; contacts: Contact[]; canWrite: boolean }) {
  const router = useRouter();
  const [draft, setDraft] = useState({ name: "", role: "", email: "", phone: "" });
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    const res = await callApi(`/api/admin/builders/${builderId}/contacts`, "POST", draft);
    setBusy(false);
    if (!res.ok) {
      setFields(res.error.fields ?? {});
      return setError(res.error.message);
    }
    setDraft({ name: "", role: "", email: "", phone: "" });
    router.refresh();
  }
  async function remove(id: string) {
    const res = await callApi(`/api/admin/builders/${builderId}/contacts/${id}`, "DELETE");
    if (!res.ok) return setError(res.error.message);
    router.refresh();
  }

  return (
    <div>
      {contacts.length === 0 ? (
        <p className="text-sm text-muted">No contacts yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {contacts.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <div>
                <p className="font-medium">{c.name}{c.role ? <span className="font-normal text-muted"> · {c.role}</span> : null}</p>
                <p className="text-muted">{[c.email, c.phone].filter(Boolean).join(" · ") || "No contact details"}</p>
              </div>
              {canWrite && <Button type="button" variant="ghost" size="sm" onClick={() => remove(c.id)} aria-label={`Remove ${c.name}`}>Remove</Button>}
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <form onSubmit={add} className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-2" noValidate>
          <Field label="Name" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} error={fields.name} />
          <Field label="Role" value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })} error={fields.role} />
          <Field label="Email" type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} error={fields.email} />
          <Field label="Phone" type="tel" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} error={fields.phone} />
          <div className="sm:col-span-2">
            {error && <p role="alert" className="mb-2 text-sm text-danger">{error}</p>}
            <Button type="submit" variant="outline" disabled={busy || !draft.name.trim()}>{busy ? "Adding…" : "Add contact"}</Button>
          </div>
        </form>
      )}
    </div>
  );
}
