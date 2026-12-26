"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";

type Mode = "confirm" | "reject" | "cancel" | "note";
const TITLE: Record<Mode, string> = { confirm: "Confirm booking", reject: "Reject booking", cancel: "Cancel booking", note: "Add internal note" };

type Props = { bookingId: string; status: string; canConfirm: boolean; canManage: boolean; base: "/api/admin" | "/api/partner" };

/** Actions render only when the viewer holds the permission and the status allows them; the server re-checks both. */
export function BookingActions({ bookingId, status, canConfirm, canManage, base }: Props) {
  const router = useRouter();
  const staff = base === "/api/admin";
  const [mode, setMode] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const modes: Mode[] = [];
  if (staff && canManage) {
    if (status === "HELD" && canConfirm) modes.push("confirm", "reject");
    if (status === "HELD" || (status === "BUILDER_CONFIRMED" && canConfirm)) modes.push("cancel");
    modes.push("note");
  } else if (!staff && status === "HELD") modes.push("cancel");

  if (modes.length === 0) return <p className="text-sm text-muted">No actions available for this booking.</p>;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!mode) return;
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    let body: Record<string, unknown>;
    if (mode === "confirm") {
      const price = text("price");
      const paise = price ? Math.round(Number(price.replace(/,/g, "")) * 100) : undefined;
      if (price && (!Number.isFinite(paise) || (paise ?? 0) <= 0)) return setErrors({ agreedPricePaise: "Enter the agreed price in rupees" });
      body = { action: "confirm", confirmationReference: text("reference"), agreedPricePaise: paise, note: text("note") || undefined };
    } else if (mode === "note") body = { action: "note", note: text("note") };
    else body = { action: mode, reason: text("reason") };

    setBusy(true);
    setMsg(null);
    setErrors({});
    const res = await callApi(`${base}/bookings/${bookingId}`, "PATCH", body);
    setBusy(false);
    if (!res.ok) {
      setErrors(res.error.fields ?? {});
      return setMsg({ tone: "danger", text: res.error.message });
    }
    setMode(null);
    setMsg({ tone: "success", text: `${TITLE[mode]}: done.` });
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {modes.map((m) => (
          <Button key={m} type="button" size="sm" variant={m === "confirm" ? "primary" : "outline"} aria-expanded={mode === m} disabled={busy} onClick={() => { setMode(mode === m ? null : m); setMsg(null); setErrors({}); }}>
            {TITLE[m]}
          </Button>
        ))}
      </div>
      {mode && (
        <form onSubmit={onSubmit} noValidate aria-label={TITLE[mode]} className="space-y-3 border border-border-strong bg-surface-2 p-4">
          {mode === "confirm" && (
            <>
              <p className="text-sm text-muted">Record that the builder has confirmed this booking. This marks the unit as booked and the lead as booked, and drafts a commission claim if an approved rule applies. No payment is taken by the platform.</p>
              <Field name="reference" label="Builder confirmation reference" required maxLength={80} error={errors.confirmationReference} />
              <Field name="price" inputMode="decimal" label="Agreed price in rupees (optional)" hint="Leave blank to keep the current agreed price." error={errors.agreedPricePaise} />
              <TextArea name="note" label="Internal note (optional)" maxLength={500} />
            </>
          )}
          {(mode === "reject" || mode === "cancel") && <TextArea name="reason" label="Reason (required)" required maxLength={500} error={errors.reason} hint="The unit is released immediately." />}
          {mode === "note" && <TextArea name="note" label="Note (visible to staff only)" required maxLength={1000} error={errors.note} />}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} variant={mode === "reject" || mode === "cancel" ? "danger" : "primary"}>{busy ? "Saving…" : TITLE[mode]}</Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setMode(null)}>Close</Button>
          </div>
        </form>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </div>
  );
}
