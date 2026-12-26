"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { api } from "./api";

export function SupportForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    setFields({});
    setState(null);
    const res = await api<{ id: string }>("/api/partner/support", { body: { subject: f.get("subject"), body: f.get("body") } });
    setBusy(false);
    if (res.ok) {
      form.reset();
      setState({ tone: "success", text: "Message sent. The team will reply here." });
      router.refresh();
    } else {
      setState({ tone: "danger", text: res.message });
      setFields(res.fields);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Field name="subject" label="Subject" required maxLength={140} error={fields.subject} />
      <TextArea name="body" label="How can we help?" required maxLength={4000} error={fields.body} />
      <Button type="submit" disabled={busy}>{busy ? "Sending..." : "Send message"}</Button>
      {state && <Notice tone={state.tone}>{state.text}</Notice>}
    </form>
  );
}

export function TicketReplyForm({ ticketId, closed }: { ticketId: string; closed: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (closed) return <Notice tone="info">This ticket is closed. Open a new ticket if you still need help.</Notice>;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError(null);
    const res = await api(`/api/partner/support/${ticketId}`, { body: { body: new FormData(form).get("body") } });
    setBusy(false);
    if (res.ok) {
      form.reset();
      router.refresh();
    } else setError(res.fields.body ?? res.message);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3" noValidate>
      <TextArea name="body" label="Reply" required maxLength={4000} error={error ?? undefined} />
      <Button type="submit" disabled={busy}>{busy ? "Sending..." : "Send reply"}</Button>
    </form>
  );
}
