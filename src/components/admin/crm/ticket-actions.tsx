"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { callApi } from "@/components/admin/api";
import { FormMessage, Labeled, inputClass, type Feedback } from "./shared";

export function ReplyForm({ ticketId, closed }: { ticketId: string; closed: boolean }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  if (closed) return <p className="text-sm text-muted">This ticket is closed. Reopen it to reply.</p>;
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setFeedback(null);
        const res = await callApi(`/api/admin/support/${ticketId}`, "POST", { body });
        setBusy(false);
        if (res.ok) {
          setBody("");
          setFeedback({ tone: "success", text: "Reply sent." });
          router.refresh();
        } else setFeedback({ tone: "danger", text: res.error.fields?.body ?? res.error.message });
      }}
    >
      <Labeled label="Reply to the requester">
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={4000} required className={`${inputClass} py-2`} />
      </Labeled>
      <FormMessage feedback={feedback} />
      <Button type="submit" disabled={busy || !body.trim()}>{busy ? "Sending…" : "Send reply"}</Button>
    </form>
  );
}

export function TicketControls({ ticketId, status, assigneeId, assignable }: { ticketId: string; status: string; assigneeId: string | null; assignable: { id: string; name: string }[] }) {
  const router = useRouter();
  const [st, setSt] = useState(status);
  const [as, setAs] = useState(assigneeId ?? "");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  async function save() {
    setBusy(true);
    setFeedback(null);
    const res = await callApi(`/api/admin/support/${ticketId}`, "PATCH", { status: st, assigneeId: as || null });
    setBusy(false);
    if (res.ok) {
      setFeedback({ tone: "success", text: "Ticket updated." });
      router.refresh();
    } else setFeedback({ tone: "danger", text: res.error.fields?.assigneeId ?? res.error.message });
  }

  return (
    <div className="space-y-3">
      <Labeled label="Status">
        <select value={st} onChange={(e) => setSt(e.target.value)} className={inputClass}>
          <option value="OPEN">Open</option>
          <option value="IN_PROGRESS">In progress</option>
          <option value="RESOLVED">Resolved</option>
          <option value="CLOSED">Closed</option>
        </select>
      </Labeled>
      <Labeled label="Assignee">
        <select value={as} onChange={(e) => setAs(e.target.value)} className={inputClass}>
          <option value="">Unassigned</option>
          {assignable.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </Labeled>
      <FormMessage feedback={feedback} />
      <Button variant="outline" onClick={save} disabled={busy || (st === status && (as || null) === assigneeId)}>{busy ? "Saving…" : "Save changes"}</Button>
    </div>
  );
}
