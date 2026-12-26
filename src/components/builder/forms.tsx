"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { api } from "@/components/partner/api";
import { MILESTONES, MILESTONE_LABEL } from "@/features/builder-portal/schema";
import { CONSTRUCTION_STATUSES } from "@/features/projects/schema";

type Feedback = { tone: "success" | "danger"; text: string } | null;

function useSubmit(url: string, onDone?: () => void) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  async function send(body: unknown, success: string) {
    setBusy(true);
    setFeedback(null);
    setFields({});
    const res = await api(url, { method: "POST", body });
    setBusy(false);
    if (res.ok) {
      setFeedback({ tone: "success", text: success });
      onDone?.();
      router.refresh();
      return true;
    }
    setFields(res.fields);
    setFeedback({ tone: "danger", text: res.message });
    return false;
  }
  return { busy, feedback, fields, send };
}

const Message = ({ feedback }: { feedback: Feedback }) => (feedback ? <Notice tone={feedback.tone}>{feedback.text}</Notice> : null);
const rupees = (paise: number | null) => (paise === null ? "" : String(paise / 100));
const toPaise = (v: string): number | null | undefined => {
  const t = v.trim();
  if (t === "") return null;
  const n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : undefined;
};

type Editable = {
  description: string;
  tagline: string;
  possessionDate: string | null;
  constructionStatus: string;
  amenities: string[];
  configurations: { label: string; type: string; priceMinPaise: number | null; priceMaxPaise: number | null }[];
};

const STATUS_LABELS: Record<string, string> = { UPCOMING: "Upcoming", NEW_LAUNCH: "New launch", UNDER_CONSTRUCTION: "Under construction", READY_TO_MOVE: "Ready to move" };

export function ProjectUpdateForm({ projectId, initial, blocked }: { projectId: string; initial: Editable; blocked: boolean }) {
  const [tagline, setTagline] = useState(initial.tagline);
  const [description, setDescription] = useState(initial.description);
  const [possession, setPossession] = useState(initial.possessionDate ?? "");
  const [status, setStatus] = useState(initial.constructionStatus);
  const [amenities, setAmenities] = useState(initial.amenities.join("\n"));
  const [prices, setPrices] = useState(initial.configurations.map((c) => ({ min: rupees(c.priceMinPaise), max: rupees(c.priceMaxPaise) })));
  const [reason, setReason] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const { busy, feedback, fields, send } = useSubmit(`/api/builder/projects/${projectId}/update-request`);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    const changes: Record<string, unknown> = {};
    if (tagline.trim() !== initial.tagline) changes.tagline = tagline.trim();
    if (description.trim() !== initial.description) changes.description = description.trim();
    if ((possession || null) !== initial.possessionDate) changes.possessionDate = possession || null;
    if (status !== initial.constructionStatus) changes.constructionStatus = status;
    const am = amenities.split("\n").map((a) => a.trim()).filter(Boolean);
    if (JSON.stringify(am) !== JSON.stringify(initial.amenities)) changes.amenities = am;
    const cfg: { label: string; priceMinPaise: number | null; priceMaxPaise: number | null }[] = [];
    for (const [i, c] of initial.configurations.entries()) {
      const min = toPaise(prices[i]!.min);
      const max = toPaise(prices[i]!.max);
      if (min === undefined || max === undefined) return setLocalError(`Enter a valid price for ${c.label}`);
      if (min !== c.priceMinPaise || max !== c.priceMaxPaise) cfg.push({ label: c.label, priceMinPaise: min, priceMaxPaise: max });
    }
    if (cfg.length) changes.configurations = cfg;
    if (Object.keys(changes).length === 0) return setLocalError("Change at least one field before sending.");
    await send({ changes, reason: reason.trim() || undefined }, "Sent for review. Our team will apply it after checking.");
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      {blocked && <Notice tone="warning">An update for this project is already waiting for review. Wait for the decision before sending another.</Notice>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tagline" value={tagline} maxLength={200} onChange={(e) => setTagline(e.target.value)} error={fields["changes.tagline"]} />
        <SelectField label="Construction status" value={status} onChange={(e) => setStatus(e.target.value)} error={fields["changes.constructionStatus"]}>
          {CONSTRUCTION_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </SelectField>
        <Field label="Possession (month)" type="month" value={possession} onChange={(e) => setPossession(e.target.value)} error={fields["changes.possessionDate"]} hint="Leave empty if not decided." />
      </div>
      <TextArea label="Description" rows={6} maxLength={8000} value={description} onChange={(e) => setDescription(e.target.value)} error={fields["changes.description"]} />
      <TextArea label="Amenities" rows={5} value={amenities} onChange={(e) => setAmenities(e.target.value)} hint="One amenity per line." error={fields["changes.amenities"]} />
      {initial.configurations.length > 0 && (
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">Price range per configuration (rupees)</legend>
          {initial.configurations.map((c, i) => (
            <div key={c.label} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr]">
              <p className="min-h-11 content-center text-sm font-medium">{c.label}</p>
              <Field label={`${c.label} minimum`} inputMode="numeric" value={prices[i]!.min} onChange={(e) => setPrices((p) => p.map((x, j) => (j === i ? { ...x, min: e.target.value } : x)))} />
              <Field label={`${c.label} maximum`} inputMode="numeric" value={prices[i]!.max} onChange={(e) => setPrices((p) => p.map((x, j) => (j === i ? { ...x, max: e.target.value } : x)))} error={fields["changes.configurations.0.priceMaxPaise"]} />
            </div>
          ))}
        </fieldset>
      )}
      <TextArea label="Note for the reviewer (optional)" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      <p className="text-sm text-muted">This does not change the listing. Photos, brochures and floor plans are not uploaded here: send them to the sales office, who add them after verification.</p>
      {localError && <Notice tone="danger">{localError}</Notice>}
      <Message feedback={feedback} />
      <Button type="submit" disabled={busy || blocked}>{busy ? "Sending…" : "Send for review"}</Button>
    </form>
  );
}

export function UnitRequestForm({ projectId, unit }: { projectId: string; unit: { id: string; code: string; status: string; pricePaise: number | null } }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"INVENTORY_STATUS" | "UNIT_PRICE">("INVENTORY_STATUS");
  const [status, setStatus] = useState(unit.status === "AVAILABLE" ? "UNAVAILABLE" : "AVAILABLE");
  const [price, setPrice] = useState(rupees(unit.pricePaise));
  const [reason, setReason] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const { busy, feedback, fields, send } = useSubmit(`/api/builder/projects/${projectId}/inventory-requests`, () => {
    setOpen(false);
    setReason("");
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    if (mode === "INVENTORY_STATUS") return void (await send({ kind: mode, unitId: unit.id, status, reason: reason.trim() }, "Request sent for review."));
    const p = toPaise(price);
    if (p === undefined || p === null) return setLocalError("Enter the new price in rupees.");
    await send({ kind: mode, unitId: unit.id, pricePaise: p, reason: reason.trim() }, "Request sent for review.");
  }

  if (!open) {
    return (
      <div>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)} aria-label={`Request a change for unit ${unit.code}`}>Request change</Button>
        {feedback?.tone === "success" && <p role="status" className="mt-1 text-xs text-success">{feedback.text}</p>}
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="min-w-64 space-y-3 border border-border bg-surface-2 p-3" noValidate aria-label={`Change request for unit ${unit.code}`}>
      <SelectField label="What should change?" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
        <option value="INVENTORY_STATUS">Availability</option>
        <option value="UNIT_PRICE">Price</option>
      </SelectField>
      {mode === "INVENTORY_STATUS" ? (
        <SelectField label="New availability" value={status} onChange={(e) => setStatus(e.target.value)} error={fields.status}>
          {["AVAILABLE", "HOLD", "BOOKED", "UNAVAILABLE"].filter((s) => s !== unit.status).map((s) => <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>)}
        </SelectField>
      ) : (
        <Field label="New price (rupees)" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} error={fields.pricePaise} />
      )}
      <TextArea label="Reason" rows={2} maxLength={500} required value={reason} onChange={(e) => setReason(e.target.value)} error={fields.reason} />
      {localError && <Notice tone="danger">{localError}</Notice>}
      <Message feedback={feedback?.tone === "danger" ? feedback : null} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>{busy ? "Sending…" : "Send request"}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}

export function BookingDecision({ bookingId, reference }: { bookingId: string; reference: string }) {
  const [mode, setMode] = useState<"idle" | "confirm" | "reject">("idle");
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const { busy, feedback, fields, send } = useSubmit(`/api/builder/bookings/${bookingId}`, () => setMode("idle"));

  if (mode === "idle") {
    return (
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setMode("confirm")} aria-label={`Confirm booking ${reference}`}>Confirm</Button>
        <Button size="sm" variant="outline" onClick={() => setMode("reject")} aria-label={`Reject booking ${reference}`}>Reject</Button>
      </div>
    );
  }
  return (
    <form
      className="min-w-64 space-y-3 border border-border bg-surface-2 p-3"
      noValidate
      aria-label={`${mode === "confirm" ? "Confirm" : "Reject"} booking ${reference}`}
      onSubmit={(e) => {
        e.preventDefault();
        void (mode === "confirm"
          ? send({ action: "confirm", confirmationReference: ref.trim(), note: note.trim() || undefined }, "Booking confirmed.")
          : send({ action: "reject", reason: reason.trim() }, "Booking rejected and the unit released."));
      }}
    >
      {mode === "confirm" ? (
        <>
          <Field label="Your confirmation reference" required value={ref} onChange={(e) => setRef(e.target.value)} error={fields.confirmationReference} hint="For example your allotment or booking form number." />
          <TextArea label="Note (optional)" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </>
      ) : (
        <TextArea label="Reason for rejecting" rows={2} required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} error={fields.reason} />
      )}
      <Message feedback={feedback?.tone === "danger" ? feedback : null} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant={mode === "reject" ? "danger" : "primary"} disabled={busy}>{busy ? "Saving…" : mode === "confirm" ? "Confirm booking" : "Reject booking"}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setMode("idle")}>Cancel</Button>
      </div>
    </form>
  );
}

export function MilestoneForm({ bookingId, reference }: { bookingId: string; reference: string }) {
  const [open, setOpen] = useState(false);
  const [milestone, setMilestone] = useState<(typeof MILESTONES)[number]>("AGREEMENT_SIGNED");
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const { busy, feedback, fields, send } = useSubmit(`/api/builder/bookings/${bookingId}/milestone`, () => {
    setOpen(false);
    setNote("");
  });

  if (!open) {
    return (
      <div>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)} aria-label={`Report a milestone for booking ${reference}`}>Report milestone</Button>
        {feedback?.tone === "success" && <p role="status" className="mt-1 text-xs text-success">{feedback.text}</p>}
      </div>
    );
  }
  return (
    <form
      className="min-w-64 space-y-3 border border-border bg-surface-2 p-3"
      noValidate
      aria-label={`Milestone for booking ${reference}`}
      onSubmit={(e) => {
        e.preventDefault();
        void send({ milestone, occurredOn: date, note: note.trim() || undefined }, "Milestone sent to finance for review.");
      }}
    >
      <SelectField label="Milestone" value={milestone} onChange={(e) => setMilestone(e.target.value as typeof milestone)} error={fields.milestone}>
        {MILESTONES.map((m) => <option key={m} value={m}>{MILESTONE_LABEL[m]}</option>)}
      </SelectField>
      <Field label="Date reached" type="date" required value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} error={fields.occurredOn} />
      <TextArea label="Note (optional)" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      <Message feedback={feedback?.tone === "danger" ? feedback : null} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>{busy ? "Sending…" : "Send to finance"}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}

export function VisitOutcomeForm({ visitId, who }: { visitId: string; who: string }) {
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<"COMPLETED" | "NO_SHOW">("COMPLETED");
  const [note, setNote] = useState("");
  const { busy, feedback, send } = useSubmit(`/api/builder/visits/${visitId}`, () => setOpen(false));

  if (!open) return <Button size="sm" variant="outline" onClick={() => setOpen(true)} aria-label={`Report the outcome of the visit with ${who}`}>Report outcome</Button>;
  return (
    <form
      className="min-w-64 space-y-3 border border-border bg-surface-2 p-3"
      noValidate
      aria-label={`Outcome for the visit with ${who}`}
      onSubmit={(e) => {
        e.preventDefault();
        void send({ outcome, note: note.trim() || undefined }, "Outcome sent to the sales office.");
      }}
    >
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">What happened?</legend>
        {(["COMPLETED", "NO_SHOW"] as const).map((o) => (
          <label key={o} className="flex min-h-11 items-center gap-3 text-sm">
            <input type="radio" name={`outcome-${visitId}`} checked={outcome === o} onChange={() => setOutcome(o)} className="size-4" />
            {o === "COMPLETED" ? "The visit took place" : "The visitor did not come"}
          </label>
        ))}
      </fieldset>
      <TextArea label="Note (optional)" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      <Message feedback={feedback?.tone === "danger" ? feedback : null} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>{busy ? "Sending…" : "Send outcome"}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}
