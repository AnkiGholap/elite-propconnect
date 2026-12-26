import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/ui/status";
import { JsonLd, breadcrumbLd } from "@/components/public/json-ld";
import { PageHeader } from "@/components/public/section";
import { siteUrl } from "@/features/public/site";
import { listPublicBuilders } from "@/server/services/public-projects";

export const metadata: Metadata = {
  title: "Builders",
  description: "Developers with projects published on ElitePropConnect.",
  alternates: { canonical: "/builders" },
};

export default async function BuildersPage() {
  const builders = await listPublicBuilders();
  return (
    <>
      <PageHeader title="Builders" intro="Developers whose projects are currently published." crumbs={[{ href: "/", label: "Home" }, { label: "Builders" }]} />
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        {builders.length === 0 ? (
          <EmptyState title="No builders yet" body="Builders appear here once they have a published project." />
        ) : (
          <ul className="grid gap-px border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {builders.map((b) => (
              <li key={b.slug} className="bg-surface">
                <Link href={`/builders/${b.slug}`} className="flex min-h-11 flex-col gap-1 p-6 hover:bg-surface-2">
                  <span className="font-display text-3xl">{b.name}</span>
                  <span className="text-sm text-muted">{b.projectCount} {b.projectCount === 1 ? "project" : "projects"} · {b.cities.join(", ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <JsonLd data={breadcrumbLd(siteUrl(), [{ name: "Home", path: "/" }, { name: "Builders", path: "/builders" }])} />
    </>
  );
}
