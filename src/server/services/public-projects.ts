import "server-only";
import { cache } from "react";
import { db } from "@/server/db";
import { projectDraftSchema, toPublicSnapshot } from "@/features/projects/schema";
import {
  matchesFilters,
  sortRecords,
  summarize,
  toPin,
  toPublicRecordView,
  type MapPin,
  type ProjectSummary,
  type PublicProjectDetail,
  type PublishedRecord,
} from "@/features/public/project-view";
import { PAGE_SIZE_DEFAULT, type PublicSearch } from "@/features/public/search-params";

const MAX_CATALOGUE = 1000;

/** Only published, non-deleted projects with an active builder; content comes from the immutable published snapshot. */
const loadPublished = cache(async (): Promise<PublishedRecord[]> => {
  const rows = await db.project.findMany({
    where: {
      status: "PUBLISHED",
      deletedAt: null,
      slug: { not: null },
      publishedVersionId: { not: null },
      builder: { active: true },
    },
    select: {
      slug: true,
      publishedAt: true,
      builder: { select: { name: true, slug: true } },
      publishedVersion: { select: { snapshot: true } },
    },
    orderBy: { publishedAt: "desc" },
    take: MAX_CATALOGUE,
  });
  const out: PublishedRecord[] = [];
  for (const r of rows) {
    if (!r.slug || !r.publishedVersion) continue;
    const parsed = projectDraftSchema.safeParse(r.publishedVersion.snapshot);
    if (!parsed.success) {
      console.error(JSON.stringify({ level: "error", message: "published snapshot failed validation", slug: r.slug }));
      continue;
    }
    out.push({ slug: r.slug, builder: r.builder, publishedAt: r.publishedAt, project: toPublicSnapshot(parsed.data) });
  }
  return out;
});

export type SearchResult = {
  items: ProjectSummary[];
  pins: MapPin[];
  total: number;
  nextCursor: string | null;
};

export async function searchPublicProjects(f: PublicSearch): Promise<SearchResult> {
  const all = await loadPublished();
  const matched = all.filter((r) => matchesFilters(r, f)).map((rec) => ({ rec, s: summarize(rec) }));
  const sorted = sortRecords(matched, f.sort ?? "relevance", f.q);
  const offset = f.cursor ? Number(f.cursor) : 0;
  const limit = f.limit ?? PAGE_SIZE_DEFAULT;
  const page = sorted.slice(offset, offset + limit);
  const next = offset + limit < sorted.length ? String(offset + limit) : null;
  return {
    items: page.map((r) => r.s),
    pins: sorted.map((r) => toPin(r.s)).filter((p): p is MapPin => p !== null),
    total: sorted.length,
    nextCursor: next,
  };
}

export async function listPublishedSummaries(f: PublicSearch = {}): Promise<ProjectSummary[]> {
  const all = await loadPublished();
  const matched = all.filter((r) => matchesFilters(r, f)).map((rec) => ({ rec, s: summarize(rec) }));
  return sortRecords(matched, f.sort ?? "newest").map((r) => r.s);
}

export type ProjectLookup =
  | { kind: "ok"; project: PublicProjectDetail; summary: ProjectSummary }
  | { kind: "redirect"; slug: string }
  | { kind: "missing" };

export async function getPublicProject(slug: string): Promise<ProjectLookup> {
  const all = await loadPublished();
  const hit = all.find((r) => r.slug === slug);
  if (hit) return { kind: "ok", project: toPublicRecordView(hit), summary: summarize(hit) };

  const redirect = await db.slugRedirect.findUnique({
    where: { oldSlug: slug },
    select: { project: { select: { slug: true, status: true, deletedAt: true } } },
  });
  const target = redirect?.project;
  if (target?.slug && target.status === "PUBLISHED" && target.deletedAt === null && all.some((r) => r.slug === target.slug)) {
    return { kind: "redirect", slug: target.slug };
  }
  return { kind: "missing" };
}

export async function getRelatedProjects(slug: string, limit = 3): Promise<ProjectSummary[]> {
  const all = await loadPublished();
  const base = all.find((r) => r.slug === slug);
  if (!base) return [];
  const score = (r: PublishedRecord) =>
    (r.project.location.locality === base.project.location.locality ? 3 : 0) +
    (r.project.location.city === base.project.location.city ? 2 : 0) +
    (r.builder.slug === base.builder.slug ? 1 : 0);
  return all
    .filter((r) => r.slug !== slug)
    .map((r) => ({ r, score: score(r) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => summarize(x.r));
}

export type Facets = {
  cities: string[];
  localities: { city: string; name: string }[];
  builders: BuilderCard[];
  amenities: string[];
};

export type BuilderCard = { slug: string; name: string; projectCount: number; cities: string[] };

export async function getFacets(): Promise<Facets> {
  const all = await loadPublished();
  const cities = new Set<string>();
  const localities = new Map<string, { city: string; name: string }>();
  const amenities = new Set<string>();
  const builders = new Map<string, BuilderCard>();
  for (const r of all) {
    const { city, locality } = r.project.location;
    cities.add(city);
    localities.set(`${city}|${locality}`, { city, name: locality });
    r.project.amenities.forEach((a) => amenities.add(a));
    const b = builders.get(r.builder.slug) ?? { slug: r.builder.slug, name: r.builder.name, projectCount: 0, cities: [] };
    b.projectCount += 1;
    if (!b.cities.includes(city)) b.cities.push(city);
    builders.set(r.builder.slug, b);
  }
  const sortStr = (a: string, b: string) => a.localeCompare(b);
  return {
    cities: [...cities].sort(sortStr),
    localities: [...localities.values()].sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name)),
    builders: [...builders.values()].sort((a, b) => a.name.localeCompare(b.name)),
    amenities: [...amenities].sort(sortStr),
  };
}

export async function listPublicBuilders(): Promise<BuilderCard[]> {
  return (await getFacets()).builders;
}

export async function getPublicBuilder(slug: string) {
  const profile = await db.builderProfile.findFirst({
    where: { slug, active: true },
    select: { name: true, slug: true, description: true, website: true },
  });
  if (!profile) return null;
  const projects = await listPublishedSummaries({ builder: slug });
  return { ...profile, projects };
}

export async function getCityOverview(citySlug: string) {
  const all = await loadPublished();
  const match = all.find((r) => cityToSlug(r.project.location.city) === citySlug);
  if (!match) return null;
  const city = match.project.location.city;
  const projects = await listPublishedSummaries({ city });
  const content = await db.locality.findMany({
    where: { status: "PUBLISHED", city: { equals: city, mode: "insensitive" } },
    select: { name: true, slug: true, description: true },
    orderBy: { name: "asc" },
  });
  const counts = new Map<string, number>();
  projects.forEach((p) => counts.set(p.locality, (counts.get(p.locality) ?? 0) + 1));
  const localities = [...counts.entries()]
    .map(([name, count]) => ({ name, count, description: content.find((c) => c.name.toLowerCase() === name.toLowerCase())?.description ?? null }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return { city, projects, localities };
}

export const cityToSlug = (city: string) => city.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export async function listCities() {
  return (await getFacets()).cities.map((name) => ({ name, slug: cityToSlug(name) }));
}

export async function listSitemapProjects() {
  const all = await loadPublished();
  return all.filter((r) => !r.project.seo.noindex).map((r) => ({ slug: r.slug, lastModified: r.publishedAt }));
}

export async function listPublishedFaqs() {
  return db.faq.findMany({ where: { published: true }, orderBy: { sortOrder: "asc" }, select: { id: true, question: true, answer: true } });
}
