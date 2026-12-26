import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { EmptyState } from "@/components/ui/status";
import { JsonLd, breadcrumbLd } from "@/components/public/json-ld";
import { ProjectCard } from "@/components/public/project-card";
import { PageHeader } from "@/components/public/section";
import { siteUrl } from "@/features/public/site";
import { getPublicBuilder } from "@/server/services/public-projects";

type Props = { params: Promise<{ slug: string }> };
const load = cache((slug: string) => getPublicBuilder(slug));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const b = await load((await params).slug);
  if (!b) return { title: "Builder not found", robots: { index: false } };
  return {
    title: b.name,
    description: b.description?.slice(0, 160) || `Projects by ${b.name} on ElitePropConnect.`,
    alternates: { canonical: `/builders/${b.slug}` },
  };
}

export default async function BuilderPage({ params }: Props) {
  const b = await load((await params).slug);
  if (!b) notFound();
  return (
    <>
      <PageHeader title={b.name} intro={b.description ?? undefined} crumbs={[{ href: "/", label: "Home" }, { href: "/builders", label: "Builders" }, { label: b.name }]} />
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <h2 className="mb-6 font-display text-3xl">Projects by {b.name}</h2>
        {b.projects.length === 0 ? (
          <EmptyState title="No published projects" body="This builder has no projects published at the moment." />
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {b.projects.map((p) => (
              <ProjectCard key={p.slug} project={p} />
            ))}
          </div>
        )}
      </div>
      <JsonLd data={breadcrumbLd(siteUrl(), [{ name: "Home", path: "/" }, { name: "Builders", path: "/builders" }, { name: b.name, path: `/builders/${b.slug}` }])} />
    </>
  );
}
