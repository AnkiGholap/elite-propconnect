import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { JsonLd, breadcrumbLd } from "@/components/public/json-ld";
import { ProjectCard } from "@/components/public/project-card";
import { PageHeader, Section } from "@/components/public/section";
import { siteUrl } from "@/features/public/site";
import { getCityOverview } from "@/server/services/public-projects";

type Props = { params: Promise<{ city: string }> };
const load = cache((city: string) => getCityOverview(city));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const o = await load((await params).city);
  if (!o) return { title: "City not found", robots: { index: false } };
  return {
    title: `Projects in ${o.city}`,
    description: `Published residential projects and localities in ${o.city}.`,
    alternates: { canonical: `/localities/${(await params).city}` },
  };
}

export default async function CityPage({ params }: Props) {
  const { city: slug } = await params;
  const o = await load(slug);
  if (!o) notFound();
  return (
    <>
      <PageHeader eyebrow="City" title={o.city} intro={`${o.projects.length} published ${o.projects.length === 1 ? "project" : "projects"} across ${o.localities.length} ${o.localities.length === 1 ? "locality" : "localities"}.`} crumbs={[{ href: "/", label: "Home" }, { label: o.city }]} />
      <Section id="localities" title="Localities">
        <ul className="grid gap-px border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
          {o.localities.map((l) => (
            <li key={l.name} className="bg-surface">
              <Link href={`/projects?city=${encodeURIComponent(o.city)}&locality=${encodeURIComponent(l.name)}`} className="flex min-h-11 flex-col gap-1 p-5 hover:bg-surface-2">
                <span className="font-display text-2xl">{l.name}</span>
                <span className="text-sm text-muted">{l.count} {l.count === 1 ? "project" : "projects"}</span>
                {l.description && <span className="text-sm">{l.description}</span>}
              </Link>
            </li>
          ))}
        </ul>
      </Section>
      <Section id="city-projects" tone="ivory" title={`Projects in ${o.city}`} action={{ href: `/projects?city=${encodeURIComponent(o.city)}`, label: "Open map search" }}>
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {o.projects.map((p) => (
            <ProjectCard key={p.slug} project={p} />
          ))}
        </div>
      </Section>
      <JsonLd data={breadcrumbLd(siteUrl(), [{ name: "Home", path: "/" }, { name: o.city, path: `/localities/${slug}` }])} />
    </>
  );
}
