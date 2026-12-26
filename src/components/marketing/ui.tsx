"use client";

import { useEffect, useId, useRef } from "react";
import { Badge } from "@/components/ui/status";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "info" | "warning" | "success" | "danger";

const POST_TONE: Record<string, Tone> = {
  DRAFT: "neutral",
  IN_REVIEW: "warning",
  APPROVED: "info",
  SCHEDULED: "info",
  PUBLISHING: "warning",
  PUBLISHED: "success",
  FAILED: "danger",
  CANCELLED: "neutral",
  STALE: "danger",
  ACTIVE: "success",
  PAUSED: "warning",
  ENDED: "neutral",
  CONNECTED: "success",
  CONFIGURED: "info",
  NOT_CONFIGURED: "neutral",
  PERMISSION_LIMITED: "warning",
  ACTION_REQUIRED: "danger",
};

const LABEL: Record<string, string> = {
  IN_REVIEW: "In review",
  NOT_CONFIGURED: "Not configured",
  PERMISSION_LIMITED: "Permission limited",
  ACTION_REQUIRED: "Action required",
};

export const statusLabel = (s: string) => LABEL[s] ?? s.charAt(0) + s.slice(1).toLowerCase();

export function StatusPill({ status }: { status: string }) {
  return <Badge tone={POST_TONE[status] ?? "neutral"}>{statusLabel(status)}</Badge>;
}

export const inputClass = "min-h-11 w-full rounded-[var(--radius)] border border-border-strong bg-surface px-3 text-[15px] aria-[invalid=true]:border-danger";

/** Native modal dialog: focus is trapped and Escape closes it. */
export function Dialog({ open, title, onClose, children, footer }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] border border-border-strong bg-surface p-0 text-text backdrop:bg-charcoal/60"
    >
      <div className="space-y-4 p-6">
        <h2 id={titleId} className="text-2xl">{title}</h2>
        {children}
      </div>
      {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-border bg-surface-2 px-6 py-4">{footer}</div>}
    </dialog>
  );
}

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  busy,
  confirmDisabled,
  danger,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  busy?: boolean;
  confirmDisabled?: boolean;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="button" variant={danger ? "danger" : "primary"} onClick={onConfirm} disabled={busy || confirmDisabled}>{busy ? "Working…" : confirmLabel}</Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}

export function Meter({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cn("border-t border-border pt-2", className)}>
      <dt className="text-xs uppercase tracking-wider text-muted">{label}</dt>
      <dd className="mt-0.5 text-lg tabular-nums">{value}</dd>
    </div>
  );
}

export const rupees = (paise: number) => `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(paise / 100)}`;

export const POST_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  IN_REVIEW: "In review",
  APPROVED: "Approved",
  SCHEDULED: "Scheduled",
  PUBLISHING: "Publishing",
  PUBLISHED: "Published",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
  STALE: "Stale",
};

export const PostBadge = ({ status }: { status: string }) => <StatusPill status={status} />;
export const IntegrationBadge = ({ status }: { status: string }) => <StatusPill status={status} />;
export const Modal = Dialog;

export function Fieldset({ legend, children }: { legend: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0 border-0 p-0">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      {children}
    </fieldset>
  );
}

export type AssetUpload = { ok: true; key: string } | { ok: false; message: string };

/** Uploads an exported creative to the marketing assets route. */
export async function postAsset(blob: Blob, name: string): Promise<AssetUpload> {
  const form = new FormData();
  form.set("file", new File([blob], name, { type: blob.type }));
  try {
    const res = await fetch("/api/marketing/assets", { method: "POST", body: form, credentials: "same-origin" });
    const data = (await res.json().catch(() => null)) as { key?: string; error?: { message?: string } } | null;
    if (res.ok && data?.key) return { ok: true, key: data.key };
    return { ok: false, message: data?.error?.message ?? "Upload failed" };
  } catch {
    return { ok: false, message: "Network error. The upload did not complete." };
  }
}
