import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Stage } from "@/features/projects/workflow";

export type Crumb = { label: string; href?: string };

export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-3">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-muted">
        {items.map((c, i) => (
          <li key={`${c.label}-${i}`} className="flex items-center gap-1">
            {i > 0 && <ChevronRight aria-hidden className="size-3.5" />}
            {c.href && i < items.length - 1 ? (
              <Link href={c.href} className="underline-offset-2 hover:text-text hover:underline">{c.label}</Link>
            ) : (
              <span aria-current={i === items.length - 1 ? "page" : undefined} className={cn(i === items.length - 1 && "text-text")}>{c.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function PageHeader({ crumbs, title, description, actions }: { crumbs: Crumb[]; title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <header className="mb-6">
      <Breadcrumbs items={crumbs} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-4xl leading-tight sm:text-[2.6rem]">{title}</h1>
          {description && <p className="mt-1 max-w-2xl text-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

const STAGE_TONE: Record<Stage, "neutral" | "info" | "warning" | "success" | "danger"> = {
  DRAFT: "neutral",
  IN_REVIEW: "warning",
  APPROVED: "info",
  PUBLISHED: "success",
  ARCHIVED: "danger",
};
export const STAGE_LABEL: Record<Stage, string> = { DRAFT: "Draft", IN_REVIEW: "In review", APPROVED: "Approved", PUBLISHED: "Published", ARCHIVED: "Archived" };

export function StageBadge({ stage, live, revision }: { stage: Stage; live?: boolean; revision?: Stage | null }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge tone={STAGE_TONE[stage]}>{STAGE_LABEL[stage]}</Badge>
      {live && stage !== "PUBLISHED" && stage !== "ARCHIVED" && <Badge tone="success">Live</Badge>}
      {revision && <Badge tone="warning">Revision: {STAGE_LABEL[revision].toLowerCase()}</Badge>}
    </span>
  );
}

export function Pagination({ page, pageCount, total, hrefFor }: { page: number; pageCount: number; total: number; hrefFor: (page: number) => string }) {
  if (pageCount <= 1) return <p className="mt-4 text-sm text-muted">{total} result{total === 1 ? "" : "s"}</p>;
  const disabled = cn(buttonClass({ variant: "outline", size: "sm" }), "pointer-events-none opacity-50");
  return (
    <nav aria-label="Pagination" className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-muted" aria-live="polite">Page {page} of {pageCount} · {total} results</p>
      <div className="flex gap-2">
        {page > 1 ? <Link href={hrefFor(page - 1)} className={buttonClass({ variant: "outline", size: "sm" })} rel="prev">Previous</Link> : <span className={disabled} aria-disabled="true">Previous</span>}
        {page < pageCount ? <Link href={hrefFor(page + 1)} className={buttonClass({ variant: "outline", size: "sm" })} rel="next">Next</Link> : <span className={disabled} aria-disabled="true">Next</span>}
      </div>
    </nav>
  );
}

export function TableShell({ children, caption }: { children: React.ReactNode; caption: string }) {
  return (
    <div className="overflow-x-auto border border-border bg-surface">
      <table className="w-full min-w-[640px] text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  );
}

export const Th = ({ children, className }: { children?: React.ReactNode; className?: string }) => (
  <th scope="col" className={cn("border-b border-border-strong bg-surface-2 px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-muted", className)}>{children}</th>
);
export const Td = ({ children, className }: { children?: React.ReactNode; className?: string }) => (
  <td className={cn("border-b border-border px-4 py-3 align-middle", className)}>{children}</td>
);

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse bg-surface-2", className)} />;
}

export function Panel({ title, children, actions, className }: { title?: string; children: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <section className={cn("border border-border bg-surface p-5", className)}>
      {(title || actions) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-2xl">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}
