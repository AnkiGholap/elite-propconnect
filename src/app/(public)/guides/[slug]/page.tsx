import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Markdown } from "@/components/cms/markdown";
import { JsonLd, breadcrumbLd } from "@/components/public/json-ld";
import { mediaUrl } from "@/components/public/project-image";
import { PageHeader, Section } from "@/components/public/section";
import { contentMetadata } from "@/features/cms/meta";
import { LOCALITY_GUIDE_FIELDS } from "@/features/cms/schema";
import { siteUrl } from "@/features/public/site";
import { getPublishedLocality } from "@/server/services/cms";
import { cityToSlug } from "@/server/services/public-projects";

type Props = { params: Promise<{ slug: string }> };
const load = cache((slug: string) => getPublishedLocality(slug));

const HEADINGS: Record<(typeof LOCALITY_GUIDE_FIELDS)[number], string> = {
  gettingAround: "Getting around",
  livingHere: "Living here",
  amenitiesAndSchools: "Amenities, schools and healthcare",
  investmentNotes: "Notes for buyers and investors",
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const g = await load((await params).slug);
  if (!g) return { title: "Guide not found", robots: { index: false } };
  const c = g.content;
  return contentMetadata({
    path: `/guides/${c.slug}`,
    title: `${c.name}, ${c.city}: locality guide`,
    description: c.summary.replace(/\s+/g, " ").slice(0, 160),
    seo: g.seo,
    type: "website",
    image: c.heroImageKey ? mediaUrl(c.heroImageKey) : null,
  });
}

export default async function LocalityGuidePage({ params }: Props) {
  const g = await load((await params).slug);
  if (!g) notFound();
  const c = g.content;
  const base = siteUrl();
  return (
    <>
      <PageHeader
        eyebrow="Locality guide"
        title={`${c.name}, ${c.city}`}
        intro={c.bestFor.length ? `Best suited to: ${c.bestFor.join(", ")}.` : undefined}
        crumbs={[{ href: "/", label: "Home" }, { href: `/localities/${cityToSlug(c.city)}`, label: c.city }, { label: c.name }]}
      />
      <div className="mx-auto max-w-3xl space-y-12 px-4 py-12 sm:px-6">
        {c.heroImageKey && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={mediaUrl(c.heroImageKey)} alt={c.heroAlt} width={1200} height={675} className="aspect-video w-full object-cover" />
        )}
        <Markdown source={c.summary} />
        {LOCALITY_GUIDE_FIELDS.filter((f) => c[f].trim()).map((f) => (
          <section key={f} aria-labelledby={`g-${f}`}>
            <h2 id={`g-${f}`} className="mb-3 font-display text-3xl">{HEADINGS[f]}</h2>
            <Markdown source={c[f]} />
          </section>
        ))}
        {c.sourcesNote && <p className="border-t border-border pt-4 text-sm text-muted">Sources and verification: {c.sourcesNote}</p>}
      </div>
      <Section id="explore" tone="ivory" title={`Projects in ${c.city}`}>
        <Link href={`/projects?city=${encodeURIComponent(c.city)}&locality=${encodeURIComponent(c.name)}`} className="inline-flex min-h-11 items-center text-burgundy underline underline-offset-4 decoration-champagne decoration-2">
          Search published projects in {c.name}
        </Link>
      </Section>
      <JsonLd data={breadcrumbLd(base, [{ name: "Home", path: "/" }, { name: c.city, path: `/localities/${cityToSlug(c.city)}` }, { name: c.name, path: `/guides/${c.slug}` }])} />
    </>
  );
}
