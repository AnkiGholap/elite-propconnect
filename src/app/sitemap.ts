import type { MetadataRoute } from "next";
import { siteUrl } from "@/features/public/site";
import { listCities, listPublicBuilders, listSitemapProjects } from "@/server/services/public-projects";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const [projects, builders, cities] = await Promise.all([listSitemapProjects(), listPublicBuilders(), listCities()]);
  const fixed = ["/", "/projects", "/builders", "/partners", "/about", "/contact", "/faq", "/privacy", "/terms", "/grievance"];
  return [
    ...fixed.map((p) => ({ url: `${base}${p}` })),
    ...projects.map((p) => ({ url: `${base}/projects/${p.slug}`, lastModified: p.lastModified ?? undefined })),
    ...builders.map((b) => ({ url: `${base}/builders/${b.slug}` })),
    ...cities.map((c) => ({ url: `${base}/localities/${c.slug}` })),
  ];
}
