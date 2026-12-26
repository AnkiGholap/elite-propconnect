import Link from "next/link";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/admin/seo", label: "Overview" },
  { href: "/admin/seo/entities", label: "Page SEO" },
  { href: "/admin/seo/redirects", label: "Redirects" },
  { href: "/admin/seo/audit", label: "Site audit" },
  { href: "/admin/seo/planning", label: "Keywords & calendar" },
];

export function SeoSubnav({ current }: { current: string }) {
  return (
    <nav aria-label="SEO sections" className="mb-6 flex flex-wrap gap-1 border-b border-border">
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={l.href === current ? "page" : undefined}
          className={cn("inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium", l.href === current ? "border-burgundy text-burgundy" : "border-transparent text-muted hover:text-text")}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
