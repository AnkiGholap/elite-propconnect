import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { Badge } from "@/components/ui/status";
import { EnquiryPanel } from "@/components/public/enquiry-panel";
import { Gallery } from "@/components/public/gallery";
import { JsonLd, breadcrumbLd } from "@/components/public/json-ld";
import { ProjectCard } from "@/components/public/project-card";
import { bedroomsLabel } from "@/components/public/project-card";
import { CardActions } from "@/components/public/card-actions";
import { formatDateIST, formatPaise } from "@/lib/format";
import { CONSTRUCTION_LABELS, TYPE_LABELS, formatPossession, priceRangeLabel } from "@/features/public/project-view";
import { siteUrl } from "@/features/public/site";
import { mediaUrl } from "@/components/public/project-image";
import { getPublicProject, getRelatedProjects } from "@/server/services/public-projects";

type Props = { params: Promise<{ slug: string }> };

const lookup = cache((slug: string) => getPublicProject(slug));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const r = await lookup(slug);
  if (r.kind !== "ok") return { title: "Project not found", robots: { index: false } };
  const p = r.project;
  const title = p.seo.title || `${p.name}, ${p.location.locality}, ${p.location.city}`;
  const description = p.seo.description || p.tagline || `${p.name} by ${p.builder.name} in ${p.location.locality}, ${p.location.city}.`;
  return {
    title,
    description,
    alternates: { canonical: `/projects/${p.slug}` },
    robots: p.seo.noindex ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: { title, description, type: "website", url: `/projects/${p.slug}` },
  };
}

export default async function ProjectDetailPage({ params }: Props) {
  const { slug } = await params;
  const r = await lookup(slug);
  if (r.kind === "redirect") permanentRedirect(`/projects/${r.slug}`);
  if (r.kind === "missing") notFound();
  const { project: p, summary } = r;
  const related = await getRelatedProjects(p.slug);
  const price = priceRangeLabel(summary.priceMinPaise, summary.priceMaxPaise, (n) => formatPaise(n));
  const priceUpdated = p.pricing.updatedAt ?? p.publishedAt;
  const bhk = bedroomsLabel(summary.bedrooms);
  const base = siteUrl();

  return (
    <>
      <div data-surface="dark" className="bg-burgundy text-ivory">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
          <nav aria-label="Breadcrumb" className="mb-5 text-sm text-ivory/80">
            <ol className="flex flex-wrap items-center gap-x-2">
              <li><Link href="/" className="underline underline-offset-4 hover:text-champagne">Home</Link> /</li>
              <li><Link href="/projects" className="underline underline-offset-4 hover:text-champagne">Projects</Link> /</li>
              <li><Link href={`/projects?city=${encodeURIComponent(p.location.city)}`} className="underline underline-offset-4 hover:text-champagne">{p.location.city}</Link> /</li>
              <li aria-current="page">{p.name}</li>
            </ol>
          </nav>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <Badge tone={p.constructionStatus === "READY_TO_MOVE" ? "success" : "neutral"}>{CONSTRUCTION_LABELS[p.constructionStatus]}</Badge>
            {p.regulatory.reraNumber && <span className="text-xs tracking-wide text-champagne">RERA {p.regulatory.reraNumber}</span>}
          </div>
          <h1 className="font-display text-5xl sm:text-6xl leading-none">{p.name}</h1>
          {p.tagline && <p className="mt-4 max-w-2xl text-lg text-ivory/85">{p.tagline}</p>}
          <p className="mt-3 text-ivory/85">
            {p.location.locality}, {p.location.city} · by <Link href={`/builders/${p.builder.slug}`} className="underline underline-offset-4 hover:text-champagne">{p.builder.name}</Link>
          </p>
        </div>
      </div>

      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-10 pb-28 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:px-8 lg:pb-14">
        <div className="min-w-0 space-y-12">
          <Gallery items={p.media} seed={p.slug} />

          <section aria-labelledby="price-h" className="border-y border-border py-6">
            <h2 id="price-h" className="text-xs font-sans uppercase tracking-[0.2em] text-bronze">Price</h2>
            <p className="mt-2 font-display text-4xl text-burgundy">{price}</p>
            <p className="mt-2 text-sm text-muted">{p.pricing.disclaimer}</p>
            {priceUpdated && <p className="mt-1 text-sm text-muted">Price last updated {formatDateIST(priceUpdated)}.</p>}
            <CardActions slug={p.slug} name={p.name} className="mt-4" />
          </section>

          <section aria-labelledby="facts-h">
            <h2 id="facts-h" className="font-display text-3xl mb-4">At a glance</h2>
            <dl className="grid grid-cols-2 gap-px border border-border bg-border sm:grid-cols-3">
              {[
                ["Status", CONSTRUCTION_LABELS[p.constructionStatus]],
                ["Possession", formatPossession(p.possessionDate, p.constructionStatus)],
                ["Property types", summary.types.map((t) => TYPE_LABELS[t]).join(", ") || "—"],
                ["Bedrooms", bhk ?? "—"],
                ["Land area", p.totalAreaAcres ? `${p.totalAreaAcres} acres` : "—"],
                ["Builder", p.builder.name],
              ].map(([k, v]) => (
                <div key={k} className="bg-surface p-4">
                  <dt className="text-xs uppercase tracking-wide text-muted">{k}</dt>
                  <dd className="mt-1 font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          {p.description && (
            <section aria-labelledby="about-h">
              <h2 id="about-h" className="font-display text-3xl mb-3">About the project</h2>
              <div className="max-w-prose space-y-3 whitespace-pre-line text-[17px] leading-relaxed">{p.description}</div>
            </section>
          )}

          <section aria-labelledby="config-h">
            <h2 id="config-h" className="font-display text-3xl mb-4">Configurations</h2>
            <div className="overflow-x-auto border border-border" role="region" aria-labelledby="config-h" tabIndex={0}>
              <table className="w-full min-w-[34rem] text-left text-sm">
                <caption className="sr-only">Available configurations with carpet area and price</caption>
                <thead className="bg-surface-2">
                  <tr>
                    {["Configuration", "Type", "Carpet area", "Price"].map((h) => (
                      <th key={h} scope="col" className="px-4 py-3 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {p.configurations.map((c, i) => (
                    <tr key={`${c.label}-${i}`} className="border-t border-border bg-surface">
                      <th scope="row" className="px-4 py-3 font-medium">{c.label}</th>
                      <td className="px-4 py-3">{TYPE_LABELS[c.type]}</td>
                      <td className="px-4 py-3">{c.carpetAreaSqft ? `${new Intl.NumberFormat("en-IN").format(c.carpetAreaSqft)} sq ft` : "—"}</td>
                      <td className="px-4 py-3">{priceRangeLabel(c.priceMinPaise, c.priceMaxPaise, (n) => formatPaise(n))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {p.amenities.length > 0 && (
            <section aria-labelledby="amen-h">
              <h2 id="amen-h" className="font-display text-3xl mb-4">Amenities</h2>
              <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                {p.amenities.map((a) => (
                  <li key={a} className="border-b border-border py-2 text-sm">{a}</li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="loc-h">
            <h2 id="loc-h" className="font-display text-3xl mb-3">Location</h2>
            <p>
              {[p.location.addressLine, p.location.locality, p.location.city, p.location.state, p.location.pincode].filter(Boolean).join(", ")}
            </p>
            {p.location.landmarks.length > 0 && (
              <ul className="mt-4 divide-y divide-border border border-border bg-surface">
                {p.location.landmarks.map((l) => (
                  <li key={l.name} className="flex justify-between gap-4 px-4 py-3 text-sm">
                    <span>{l.name}</span>
                    <span className="text-muted">{l.distanceKm} km</span>
                  </li>
                ))}
              </ul>
            )}
            <Link href={`/projects?city=${encodeURIComponent(p.location.city)}&locality=${encodeURIComponent(p.location.locality)}`} className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-burgundy underline underline-offset-4">
              See nearby projects on the map
            </Link>
          </section>

          <section aria-labelledby="rera-h" className="border border-border bg-surface-2 p-6">
            <h2 id="rera-h" className="font-display text-3xl mb-3">RERA details</h2>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted">Registration number</dt>
                <dd className="font-medium">{p.regulatory.reraNumber ?? "Not provided"}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted">Authority</dt>
                <dd className="font-medium">{p.regulatory.reraAuthority ?? "Not provided"}</dd>
              </div>
            </dl>
            {p.regulatory.disclaimer && <p className="mt-4 text-sm text-muted">{p.regulatory.disclaimer}</p>}
            <p className="mt-3 text-sm text-muted">Confirm this registration on the relevant state RERA portal before making any payment.</p>
          </section>

          {p.documents.filter((d) => d.storageKey.startsWith("public/")).length > 0 && (
            <section aria-labelledby="docs-h">
              <h2 id="docs-h" className="font-display text-3xl mb-3">Documents</h2>
              <ul className="space-y-1">
                {p.documents
                  .filter((d) => d.storageKey.startsWith("public/"))
                  .map((d) => (
                    <li key={d.storageKey}>
                      <a href={mediaUrl(d.storageKey)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-burgundy underline underline-offset-4">
                        {d.title}
                      </a>
                    </li>
                  ))}
              </ul>
            </section>
          )}
        </div>

        <div>
          <EnquiryPanel projectSlug={p.slug} projectName={p.name} priceLine={price} />
        </div>
      </div>

      {related.length > 0 && (
        <section aria-labelledby="related-h" className="bg-surface-2 py-14">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <h2 id="related-h" className="font-display text-3xl mb-6">Related projects</h2>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {related.map((x) => (
                <ProjectCard key={x.slug} project={x} />
              ))}
            </div>
          </div>
        </section>
      )}

      <JsonLd
        data={breadcrumbLd(base, [
          { name: "Home", path: "/" },
          { name: "Projects", path: "/projects" },
          { name: p.name, path: `/projects/${p.slug}` },
        ])}
      />
    </>
  );
}
