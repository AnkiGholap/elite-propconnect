"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";

type Props = { bookingId: string; base: "/api/admin" | "/api/partner" };

export function DocumentUpload({ bookingId, base }: Props) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return setMsg({ tone: "danger", text: "Choose a file to upload." });
    if (file.size > 10 * 1024 * 1024) return setMsg({ tone: "danger", text: "The file is larger than 10 MB." });
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`${base}/bookings/${bookingId}/documents`, { method: "POST", body: form, credentials: "same-origin" });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        return setMsg({ tone: "danger", text: data?.error?.message ?? "The upload failed. Try again." });
      }
      formRef.current?.reset();
      setMsg({ tone: "success", text: "Document uploaded." });
      router.refresh();
    } catch {
      setMsg({ tone: "danger", text: "Network error. The upload did not complete." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-3">
      <Field name="title" label="Document title" required maxLength={120} placeholder="Token receipt, ID proof, application form" />
      <div className="space-y-1.5">
        <label htmlFor={`file-${bookingId}`} className="text-sm font-medium">File (PDF, JPG or PNG, up to 10 MB)</label>
        <input id={`file-${bookingId}`} name="file" type="file" accept="application/pdf,image/jpeg,image/png" required className="block w-full min-h-11 border border-border-strong bg-surface px-3 py-2 text-sm" />
      </div>
      <p className="text-xs text-muted">Files are stored privately and open only for the people involved in this booking.</p>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Button type="submit" variant="outline" disabled={busy}>{busy ? "Uploading…" : "Upload document"}</Button>
    </form>
  );
}
