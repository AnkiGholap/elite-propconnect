import type { MetadataRoute } from "next";
import { siteUrl } from "@/features/public/site";
import { listSitemapContent } from "@/server/services/cms";
import { listCities, listPublicBuilders, listSitemapProjects } from "@/server/services/public-projects";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const [projects, builders, cities, content] = await Promise.all([listSitemapProjects(), listPublicBuilders(), listCities(), listSitemapContent()]);
  const fixed = ["/", "/projects", "/builders", "/partners", "/about", "/contact", "/faq", "/privacy", "/terms", "/grievance"];
  return [
    ...fixed.map((p) => ({ url: `${base}${p}` })),
    ...projects.map((p) => ({ url: `${base}/projects/${p.slug}`, lastModified: p.lastModified ?? undefined })),
    ...builders.map((b) => ({ url: `${base}/builders/${b.slug}` })),
    ...cities.map((c) => ({ url: `${base}/localities/${c.slug}` })),
    ...(content.posts.length ? [{ url: `${base}/blog` }] : []),
    ...content.posts.map((p) => ({ url: `${base}/blog/${p.slug}`, lastModified: p.lastModified })),
    ...content.pages.map((p) => ({ url: `${base}/pages/${p.slug}`, lastModified: p.lastModified })),
    ...content.localities.map((l) => ({ url: `${base}/guides/${l.slug}` })),
  ];
}
