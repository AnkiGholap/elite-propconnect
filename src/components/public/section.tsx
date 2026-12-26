import Link from "next/link";
import { cn } from "@/lib/utils";

export function Section({
  id,
  eyebrow,
  title,
  action,
  children,
  tone = "light",
  className,
}: {
  id?: string;
  eyebrow?: string;
  title: string;
  action?: { href: string; label: string };
  children: React.ReactNode;
  tone?: "light" | "ivory";
  className?: string;
}) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-h` : undefined} className={cn(tone === "ivory" ? "bg-surface-2" : "bg-bg", "py-14 sm:py-20", className)}>
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
          <div>
            {eyebrow && <p className="text-xs uppercase tracking-[0.2em] text-bronze mb-2">{eyebrow}</p>}
            <h2 id={id ? `${id}-h` : undefined} className="font-display text-3xl sm:text-4xl leading-tight">
              {title}
            </h2>
          </div>
          {action && (
            <Link href={action.href} className="inline-flex min-h-11 items-center text-sm font-medium text-burgundy underline underline-offset-4 decoration-champagne decoration-2">
              {action.label}
            </Link>
          )}
        </div>
        {children}
      </div>
    </section>
  );
}

export function PageHeader({ eyebrow, title, intro, crumbs }: { eyebrow?: string; title: string; intro?: string; crumbs?: { href?: string; label: string }[] }) {
  return (
    <div data-surface="dark" className="bg-burgundy text-ivory">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
        {crumbs && (
          <nav aria-label="Breadcrumb" className="mb-5 text-sm text-ivory/80">
            <ol className="flex flex-wrap items-center gap-x-2">
              {crumbs.map((c, i) => (
                <li key={c.label} className="flex items-center gap-2">
                  {c.href ? (
                    <Link href={c.href} className="inline-flex min-h-6 items-center underline underline-offset-4 hover:text-champagne">
                      {c.label}
                    </Link>
                  ) : (
                    <span aria-current="page">{c.label}</span>
                  )}
                  {i < crumbs.length - 1 && <span aria-hidden>/</span>}
                </li>
              ))}
            </ol>
          </nav>
        )}
        {eyebrow && <p className="text-xs uppercase tracking-[0.22em] text-champagne mb-3">{eyebrow}</p>}
        <h1 className="font-display text-4xl sm:text-6xl leading-[1.02] max-w-3xl">{title}</h1>
        {intro && <p className="mt-5 max-w-2xl text-ivory/85 text-lg">{intro}</p>}
      </div>
    </div>
  );
}
