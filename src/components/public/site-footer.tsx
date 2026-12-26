import Link from "next/link";
import { Wordmark } from "@/components/brand";

const COLS = [
  {
    title: "Discover",
    links: [
      { href: "/projects", label: "All projects" },
      { href: "/projects?status=NEW_LAUNCH", label: "New launches" },
      { href: "/projects?status=READY_TO_MOVE", label: "Ready to move" },
      { href: "/builders", label: "Builders" },
      { href: "/compare", label: "Compare" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/about", label: "About" },
      { href: "/partners", label: "Join as Partner" },
      { href: "/contact", label: "Contact" },
      { href: "/faq", label: "FAQ" },
      { href: "/blog", label: "Journal" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/privacy", label: "Privacy notice" },
      { href: "/terms", label: "Terms of use" },
      { href: "/grievance", label: "Grievance redressal" },
      { href: "/privacy-request", label: "Privacy requests" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer data-surface="dark" className="bg-oxblood text-ivory/85">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-14 grid gap-10 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="space-y-4 max-w-sm">
          <Wordmark className="text-ivory" />
          <p className="text-sm leading-relaxed">
            A curated network connecting home seekers, builders and channel partners across India. Project details, prices and availability are supplied by builders and change without notice.
          </p>
        </div>
        {COLS.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <h2 className="font-sans text-xs uppercase tracking-[0.18em] text-champagne mb-3">{c.title}</h2>
            <ul>
              {c.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="inline-flex min-h-11 items-center text-sm hover:text-champagne">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-champagne/20">
        <p className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-5 text-xs text-ivory/70">
          RERA registration numbers are shown on each project page and should be verified on the relevant state RERA portal before any payment.
        </p>
      </div>
    </footer>
  );
}
