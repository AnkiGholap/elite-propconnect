"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { Badge } from "@/components/ui/status";
import { LEAD_STATUS_LABEL, type LeadStatusValue } from "@/features/crm/status";
import { cn } from "@/lib/utils";

const TONE: Record<LeadStatusValue, "neutral" | "info" | "warning" | "success" | "danger"> = {
  NEW: "info",
  CONTACTED: "neutral",
  QUALIFIED: "neutral",
  SITE_VISIT: "warning",
  NEGOTIATION: "warning",
  BOOKED: "success",
  LOST: "danger",
};

export function LeadStatusBadge({ status }: { status: string }) {
  const s = status as LeadStatusValue;
  return <Badge tone={TONE[s] ?? "neutral"}>{LEAD_STATUS_LABEL[s] ?? status}</Badge>;
}

export const sourceLabel = (s: string) => s.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export const inputClass =
  "block min-h-11 w-full rounded-[var(--radius)] border border-border-strong bg-surface px-3 text-[15px] font-normal aria-[invalid=true]:border-danger";

export function Drawer({ open, onOpenChange, title, description, children }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: React.ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className={cn("fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col overflow-y-auto border-l border-border-strong bg-surface p-6 shadow-xl focus:outline-none")}>
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="font-display text-2xl">{title}</Dialog.Title>
              {description ? <Dialog.Description className="mt-1 text-sm text-muted">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
            </div>
            <Dialog.Close aria-label="Close" className="grid size-11 shrink-0 place-items-center text-muted hover:text-text">
              <X aria-hidden className="size-5" />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export type Feedback = { tone: "success" | "danger"; text: string } | null;

export function FormMessage({ feedback }: { feedback: Feedback }) {
  if (!feedback) return null;
  return (
    <p role={feedback.tone === "danger" ? "alert" : "status"} className={cn("border p-3 text-sm", feedback.tone === "danger" ? "border-danger/40 bg-[#fbeeee] text-danger" : "border-success/40 bg-[#e6f2ec] text-success")}>
      {feedback.text}
    </p>
  );
}

export function Labeled({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5 text-sm font-medium">
      <span>{label}</span>
      {children}
      {hint && !error && <span className="block text-xs font-normal text-muted">{hint}</span>}
      {error && <span role="alert" className="block text-xs font-normal text-danger">{error}</span>}
    </label>
  );
}
