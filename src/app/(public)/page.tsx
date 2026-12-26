import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/status";
import { Finder } from "@/components/public/finder";
import { Plate, ProjectImage } from "@/components/public/project-image";
import { ProjectCard } from "@/components/public/project-card";
import { Section } from "@/components/public/section";
import { formatPaise } from "@/lib/format";
import { priceRangeLabel } from "@/features/public/project-view";
import { getFacets, listPublishedSummaries } from "@/server/services/public-projects";

export const metadata: Metadata = {
  title: { absolute: "ElitePropConnect — Curated residences across India" },
  description: "Browse residences from established builders with RERA details, price disclaimers and last-updated dates on every listing.",
  alternates: { canonical: "/" },
  openGraph: { title: "ElitePropConnect — Curated residences across India", description: "Browse residences from established builders across India.", type: "website" },
};

const BUYER_STEPS = [
  { t: "Search with the map", d: "Narrow by city, budget and bedrooms, then see where each project actually sits." },
  { t: "Compare up to three", d: "Put prices, possession dates and configurations side by side before you commit time." },
  { t: "Book a site visit", d: "Send one enquiry and our team follows up to arrange the visit with the builder." },
];
const PARTNER_STEPS = [
  { t: "Apply and get verified", d: "Register your firm and submit KYC. Approval is manual and recorded." },
  { t: "Work approved projects", d: "Access partner-only terms, share referral links and register leads with ownership tracking." },
  { t: "Track every lead", d: "Follow visits, bookings and commission claims in one workspace." },
];

export default async function HomePage() {
  const [facets, recent, launches, ready] = await Promise.all([
    getFacets(),
    listPublishedSummaries({ sort: "newest" }),
    listPublishedSummaries({ status: "NEW_LAUNCH", sort: "newest" }),
    listPublishedSummaries({ status: "READY_TO_MOVE", sort: "newest" }),
  ]);
  const inset = recent[0] ?? null;
  const shown = new Set<string>();
  const take = (list: typeof recent, n: number) => {
    const out = list.filter((p) => !shown.has(p.slug)).slice(0, n);
    out.forEach((p) => shown.add(p.slug));
    return out;
  };
  const launchCards = take(launches, 4);
  const recentCards = take(recent, 6);
  const readyCards = take(ready, 3);

  return (
    <>
      <section data-surface="dark" className="bg-burgundy text-ivory overflow-hidden" aria-labelledby="hero-h">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16">
          <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-0">
            <div className="relative z-10 lg:pr-10 pb-6">
              <p className="text-xs uppercase tracking-[0.24em] text-champagne mb-5">Premium homes across India</p>
              <h1 id="hero-h" className="font-display text-5xl sm:text-7xl lg:text-[5.5rem] leading-[0.95] text-ivory">
                Addresses worth the walk-through.
              </h1>
              <p className="mt-6 max-w-md text-lg text-ivory/85">
                Residences from established builders, each listed with its RERA registration, a plain price disclaimer and the date the price was last updated.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/projects" className={buttonClass({ variant: "champagne", size: "lg" })}>
                  Explore Projects
                </Link>
                <Link href="/partners" className={buttonClass({ variant: "outlineLight", size: "lg" })}>
                  Join as Partner
                </Link>
              </div>
            </div>
            <div className="relative lg:-mr-[calc((100vw-80rem)/2+2rem)] lg:min-h-[26rem]">
              <div className="relative aspect-[16/10] lg:aspect-auto lg:absolute lg:inset-0 border border-champagne/30">
                <Plate seed="home-panorama" />
              </div>
              {inset && (
                <Link
                  href={`/projects/${inset.slug}`}
                  className="group absolute -bottom-6 left-4 sm:left-8 lg:-left-6 w-[58%] sm:w-[44%] lg:w-[36%] border border-champagne bg-oxblood p-1.5 focus-visible:outline-champagne"
                >
                  <ProjectImage media={inset.hero} seed={`${inset.slug}-inset`} className="aspect-[4/3]" showKind={false} />
                  <span className="block px-1.5 pt-2 pb-1">
                    <span className="block text-[11px] uppercase tracking-[0.18em] text-champagne">Recently published</span>
                    <span className="block font-display text-xl leading-tight">{inset.name}</span>
                    <span className="block text-xs text-ivory/80">
                      {inset.locality}, {inset.city} · {priceRangeLabel(inset.priceMinPaise, inset.priceMaxPaise, (n) => formatPaise(n))}
                    </span>
                  </span>
                </Link>
              )}
            </div>
          </div>
        </div>
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pb-10 pt-14 sm:pt-12">
          <Finder cities={facets.cities} />
        </div>
      </section>

      {recent.length === 0 ? (
        <Section title="Projects">
          <EmptyState title="No projects are published yet" body="Published projects appear here as soon as they are approved by the editorial team." />
        </Section>
      ) : (
        <>
          {launchCards.length > 0 && (
            <Section id="launches" eyebrow="Just launched" title="New launches" action={{ href: "/projects?status=NEW_LAUNCH", label: "All new launches" }}>
              <CardGrid>{launchCards.map((p, i) => <ProjectCard key={p.slug} project={p} priority={i === 0} />)}</CardGrid>
            </Section>
          )}
          {recentCards.length > 0 && (
            <Section id="recent" tone="ivory" eyebrow="Recently published" title="Featured projects" action={{ href: "/projects", label: "Browse all projects" }}>
              <CardGrid>{recentCards.map((p) => <ProjectCard key={p.slug} project={p} />)}</CardGrid>
            </Section>
          )}
          {readyCards.length > 0 && (
            <Section id="ready" eyebrow="Move in soon" title="Ready to move" action={{ href: "/projects?status=READY_TO_MOVE", label: "All ready homes" }}>
              <CardGrid>{readyCards.map((p) => <ProjectCard key={p.slug} project={p} />)}</CardGrid>
            </Section>
          )}
        </>
      )}

      {facets.builders.length > 0 && (
        <Section id="builders" tone="ivory" eyebrow="Developers" title="Builders on the platform" action={{ href: "/builders", label: "All builders" }}>
          <ul className="grid gap-px bg-border border border-border sm:grid-cols-2 lg:grid-cols-3">
            {facets.builders.slice(0, 6).map((b) => (
              <li key={b.slug} className="bg-surface">
                <Link href={`/builders/${b.slug}`} className="flex min-h-11 flex-col gap-1 p-5 hover:bg-surface-2">
                  <span className="font-display text-2xl">{b.name}</span>
                  <span className="text-sm text-muted">
                    {b.projectCount} {b.projectCount === 1 ? "project" : "projects"} · {b.cities.join(", ")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {facets.localities.length > 0 && (
        <Section id="localities" eyebrow="Neighbourhoods" title="Explore by locality">
          <ul className="flex flex-wrap gap-2">
            {facets.localities.slice(0, 18).map((l) => (
              <li key={`${l.city}-${l.name}`}>
                <Link
                  href={`/projects?city=${encodeURIComponent(l.city)}&locality=${encodeURIComponent(l.name)}`}
                  className="inline-flex min-h-11 items-center border border-border-strong bg-surface px-4 text-sm hover:border-burgundy hover:text-burgundy"
                >
                  {l.name}, {l.city}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section id="how" tone="ivory" eyebrow="How it works" title="For buyers and for partners">
        <div className="grid gap-10 md:grid-cols-2">
          <Steps label="For home seekers" steps={BUYER_STEPS} cta={{ href: "/projects", label: "Start searching" }} />
          <Steps label="For channel partners" steps={PARTNER_STEPS} cta={{ href: "/partners", label: "Join as Partner" }} />
        </div>
      </Section>
    </>
  );
}

function CardGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{children}</div>;
}

function Steps({ label, steps, cta }: { label: string; steps: { t: string; d: string }[]; cta: { href: string; label: string } }) {
  return (
    <div className="border-t-2 border-burgundy pt-5">
      <h3 className="font-display text-2xl mb-5">{label}</h3>
      <ol className="space-y-5">
        {steps.map((s, i) => (
          <li key={s.t} className="grid grid-cols-[2.5rem_1fr] gap-3">
            <span aria-hidden className="font-display text-3xl text-bronze leading-none">{i + 1}</span>
            <div>
              <p className="font-medium">{s.t}</p>
              <p className="text-sm text-muted">{s.d}</p>
            </div>
          </li>
        ))}
      </ol>
      <Link href={cta.href} className={cn(buttonClass({ variant: "outline" }), "mt-6")}>
        {cta.label}
      </Link>
    </div>
  );
}
