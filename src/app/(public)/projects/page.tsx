import type { Metadata } from "next";
import { SearchExperience } from "@/components/public/search-experience";
import { JsonLd, breadcrumbLd } from "@/components/public/json-ld";
import { parseSearchLenient } from "@/features/public/search-params";
import { siteUrl } from "@/features/public/site";
import { getFacets, searchPublicProjects } from "@/server/services/public-projects";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const hasParams = Object.keys(await searchParams).length > 0;
  return {
    title: "Search projects",
    description: "Search residences by city, budget, bedrooms and possession, with a map of every matching project.",
    alternates: { canonical: "/projects" },
    robots: hasParams ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: { title: "Search projects · ElitePropConnect", description: "Search residences across India on a map or as a list.", type: "website" },
  };
}

export default async function ProjectsPage({ searchParams }: Props) {
  const search = parseSearchLenient(await searchParams);
  const [result, facets] = await Promise.all([searchPublicProjects({ ...search, cursor: undefined, limit: undefined }), getFacets()]);
  const base = siteUrl();
  return (
    <>
      <SearchExperience search={search} result={result} facets={facets} />
      <JsonLd data={breadcrumbLd(base, [{ name: "Home", path: "/" }, { name: "Projects", path: "/projects" }])} />
    </>
  );
}
