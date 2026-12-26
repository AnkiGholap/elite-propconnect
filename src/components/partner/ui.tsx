import Link from "next/link";
import { Badge } from "@/components/ui/status";
import { LEAD_STATUS_LABEL, type LeadStatusValue } from "@/features/crm/status";
import { cn } from "@/lib/utils";

export function PageHeader({ title, intro, action, eyebrow }: { title: string; intro?: string; action?: React.ReactNode; eyebrow?: string }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-xs uppercase tracking-widest text-bronze">{eyebrow}</p>}
        <h1 className="font-display text-4xl leading-tight sm:text-[44px]">{title}</h1>
        {intro && <p className="mt-2 max-w-2xl text-muted">{intro}</p>}
      </div>
      {action}
    </header>
  );
}

export function Card({ title, children, className, action, id }: { title?: string; children: React.ReactNode; className?: string; action?: React.ReactNode; id?: string }) {
  return (
    <section id={id} className={cn("border border-border bg-surface p-5", className)} aria-labelledby={title ? `${id ?? title}-h`.replace(/\s+/g, "-") : undefined}>
      {title && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id={`${id ?? title}-h`.replace(/\s+/g, "-")} className="font-display text-2xl">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const STATUS_TONE: Record<LeadStatusValue, "neutral" | "info" | "warning" | "success" | "danger"> = {
  NEW: "info",
  CONTACTED: "neutral",
  QUALIFIED: "info",
  SITE_VISIT: "warning",
  NEGOTIATION: "warning",
  BOOKED: "success",
  LOST: "danger",
};

export const LeadStatusBadge = ({ status }: { status: LeadStatusValue }) => <Badge tone={STATUS_TONE[status]}>{LEAD_STATUS_LABEL[status]}</Badge>;

export function TextLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn("font-medium text-burgundy underline decoration-border-strong underline-offset-4 hover:decoration-burgundy", className)}>
      {children}
    </Link>
  );
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" className="space-y-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-16 animate-pulse bg-surface-2" />
      ))}
    </div>
  );
}

export function DefinitionList({ items }: { items: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
      {items.map((i) => (
        <div key={i.label}>
          <dt className="text-xs uppercase tracking-wider text-muted">{i.label}</dt>
          <dd className="mt-0.5 break-words">{i.value || <span className="text-muted">Not provided</span>}</dd>
        </div>
      ))}
    </dl>
  );
}
