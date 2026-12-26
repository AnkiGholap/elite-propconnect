import Link from "next/link";
import { Wordmark } from "@/components/brand";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/projects", label: "Projects" },
  { href: "/projects?status=NEW_LAUNCH", label: "New launches" },
  { href: "/builders", label: "Builders" },
  { href: "/about", label: "About" },
] as const;

const link = "inline-flex items-center min-h-11 px-3 text-sm tracking-wide text-ivory/90 hover:text-champagne";

export function SiteHeader() {
  return (
    <header data-surface="dark" className="bg-burgundy text-ivory border-b border-champagne/20">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 py-2">
        <Wordmark className="text-ivory min-h-11 inline-flex items-center" />
        <nav aria-label="Primary" className="hidden md:flex items-center gap-1">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={link}>
              {n.label}
            </Link>
          ))}
          <Link href="/partners" className={link}>
            Join as Partner
          </Link>
          <span aria-hidden className="mx-2 h-5 w-px bg-champagne/30" />
          <Link href="/login" className={link}>
            Sign in
          </Link>
        </nav>
        <details className="md:hidden relative group">
          <summary className="list-none cursor-pointer min-h-11 min-w-11 inline-flex items-center justify-center border border-champagne/40 px-3 text-sm [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">Menu</span>
            <span className="hidden group-open:inline">Close</span>
          </summary>
          <nav aria-label="Primary mobile" className="absolute right-0 top-full z-50 mt-2 w-64 border border-champagne/30 bg-oxblood p-2 shadow-none">
            {[...NAV, { href: "/partners", label: "Join as Partner" }, { href: "/login", label: "Sign in" }].map((n) => (
              <Link key={n.href} href={n.href} className="flex min-h-11 items-center px-3 text-ivory hover:bg-white/10">
                {n.label}
              </Link>
            ))}
            <Link href="/contact" className={cn(buttonClass({ variant: "champagne" }), "mt-2 w-full")}>
              Contact us
            </Link>
          </nav>
        </details>
      </div>
    </header>
  );
}
