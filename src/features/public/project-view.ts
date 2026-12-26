import { toPublicSnapshot, type ProjectDraft, type PublicProject } from "@/features/projects/schema";
import type { PublicSearch, Sort } from "./search-params";

export type BuilderRef = { name: string; slug: string };

export type ProjectSummary = {
  slug: string;
  name: string;
  tagline: string;
  builder: BuilderRef;
  city: string;
  locality: string;
  state: string;
  constructionStatus: ProjectDraft["constructionStatus"];
  possessionDate: string | null;
  types: ProjectDraft["configurations"][number]["type"][];
  bedrooms: number[];
  priceMinPaise: number | null;
  priceMaxPaise: number | null;
  reraNumber: string | null;
  hero: { storageKey: string; alt: string; kind: string } | null;
  amenities: string[];
  coords: { lat: number; lng: number } | null;
  publishedAt: string | null;
};

export type MapPin = { slug: string; name: string; locality: string; lat: number; lng: number; priceMinPaise: number | null };

export type PublishedRecord = { slug: string; builder: BuilderRef; publishedAt: Date | null; project: PublicProject };

/** Builds a card-level view model; always derived from the public snapshot, never the raw draft. */
export function summarize(rec: PublishedRecord): ProjectSummary {
  const p = rec.project;
  const prices = p.configurations.flatMap((c) => [c.priceMinPaise, c.priceMaxPaise]).filter((n): n is number => n !== null);
  const hero = p.media.find((m) => m.isHero) ?? p.media.find((m) => m.kind === "PHOTO" || m.kind === "RENDER" || m.kind === "ILLUSTRATION");
  const verified = p.location.coordsVerified && p.location.latitude !== null && p.location.longitude !== null;
  return {
    slug: rec.slug,
    name: p.name,
    tagline: p.tagline,
    builder: rec.builder,
    city: p.location.city,
    locality: p.location.locality,
    state: p.location.state,
    constructionStatus: p.constructionStatus,
    possessionDate: p.possessionDate,
    types: [...new Set(p.configurations.map((c) => c.type))],
    bedrooms: [...new Set(p.configurations.map((c) => c.bedrooms).filter((b): b is number => b !== null))].sort((a, b) => a - b),
    priceMinPaise: prices.length ? Math.min(...prices) : null,
    priceMaxPaise: prices.length ? Math.max(...prices) : null,
    reraNumber: p.regulatory.reraNumber,
    hero: hero ? { storageKey: hero.storageKey, alt: hero.alt, kind: hero.kind } : null,
    amenities: p.amenities.slice(0, 6),
    coords: verified ? { lat: p.location.latitude as number, lng: p.location.longitude as number } : null,
    publishedAt: rec.publishedAt?.toISOString() ?? null,
  };
}

export const toPin = (s: ProjectSummary): MapPin | null =>
  s.coords ? { slug: s.slug, name: s.name, locality: s.locality, lat: s.coords.lat, lng: s.coords.lng, priceMinPaise: s.priceMinPaise } : null;

const ci = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function matchesQuery(rec: PublishedRecord, q: string): boolean {
  const p = rec.project;
  const hay = [p.name, p.tagline, p.location.locality, p.location.city, p.location.pincode ?? "", rec.builder.name].join(" ").toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((t) => hay.includes(t));
}

/**
 * Filters published records in memory. Postgres already restricts to published, non-deleted rows;
 * the remaining predicates read the immutable published snapshot so results can never disagree with
 * what the detail page shows. At the current catalogue size (hundreds) this is cheaper than keeping
 * a denormalised projection in sync; move city/type/price to indexed ProjectLocation/PropertyConfiguration
 * columns (already indexed) once the catalogue grows past a few thousand projects.
 */
export function matchesFilters(rec: PublishedRecord, f: PublicSearch): boolean {
  const p = rec.project;
  if (f.q && !matchesQuery(rec, f.q)) return false;
  if (f.city && !ci(p.location.city, f.city)) return false;
  if (f.locality && !ci(p.location.locality, f.locality)) return false;
  if (f.builder && rec.builder.slug !== f.builder) return false;
  if (f.status && p.constructionStatus !== f.status) return false;
  if (f.possession && !(p.constructionStatus === "READY_TO_MOVE" || (p.possessionDate !== null && p.possessionDate <= f.possession))) return false;
  if (f.amenities?.length) {
    const have = new Set(p.amenities.map((a) => a.toLowerCase()));
    if (!f.amenities.every((a) => have.has(a.toLowerCase()))) return false;
  }
  if (f.bbox) {
    const [w, s, e, n] = f.bbox;
    const { latitude: lat, longitude: lng, coordsVerified } = p.location;
    if (!coordsVerified || lat === null || lng === null || lng < w || lng > e || lat < s || lat > n) return false;
  }
  if (f.slugs && !f.slugs.includes(rec.slug)) return false;

  const configs = p.configurations.filter((c) => {
    if (f.type && c.type !== f.type) return false;
    if (f.bedrooms !== undefined) {
      if (c.bedrooms === null) return false;
      if (f.bedrooms >= 4 ? c.bedrooms < 4 : c.bedrooms !== f.bedrooms) return false;
    }
    if (f.budgetMin !== undefined || f.budgetMax !== undefined) {
      const lo = c.priceMinPaise ?? c.priceMaxPaise;
      const hi = c.priceMaxPaise ?? c.priceMinPaise;
      if (lo === null || hi === null) return false;
      if (f.budgetMin !== undefined && hi < f.budgetMin) return false;
      if (f.budgetMax !== undefined && lo > f.budgetMax) return false;
    }
    return true;
  });
  const configFiltered = f.type !== undefined || f.bedrooms !== undefined || f.budgetMin !== undefined || f.budgetMax !== undefined;
  return !configFiltered || configs.length > 0;
}

const STATUS_RANK = { READY_TO_MOVE: 0, NEW_LAUNCH: 1, UNDER_CONSTRUCTION: 2, UPCOMING: 3 } as const;

function relevance(rec: PublishedRecord, q?: string): number {
  if (!q) return 0;
  const t = q.toLowerCase();
  const p = rec.project;
  return (p.name.toLowerCase().includes(t) ? 4 : 0) + (p.location.locality.toLowerCase().includes(t) ? 2 : 0) + (rec.builder.name.toLowerCase().includes(t) ? 1 : 0);
}

export function sortRecords(records: { rec: PublishedRecord; s: ProjectSummary }[], sort: Sort, q?: string) {
  const time = (r: { rec: PublishedRecord }) => r.rec.publishedAt?.getTime() ?? 0;
  const byNewest = (a: (typeof records)[number], b: (typeof records)[number]) => time(b) - time(a) || a.s.name.localeCompare(b.s.name);
  const nullsLast = (v: number | null, dir: 1 | -1) => (v === null ? Number.POSITIVE_INFINITY : v * dir);
  return [...records].sort((a, b) => {
    switch (sort) {
      case "price_asc":
        return nullsLast(a.s.priceMinPaise, 1) - nullsLast(b.s.priceMinPaise, 1) || byNewest(a, b);
      case "price_desc":
        return nullsLast(a.s.priceMaxPaise, -1) - nullsLast(b.s.priceMaxPaise, -1) || byNewest(a, b);
      case "possession": {
        const key = (r: typeof a) => (r.s.constructionStatus === "READY_TO_MOVE" ? "0000-00" : (r.s.possessionDate ?? "9999-99"));
        return key(a).localeCompare(key(b)) || byNewest(a, b);
      }
      case "newest":
        return byNewest(a, b);
      default:
        return relevance(b.rec, q) - relevance(a.rec, q) || STATUS_RANK[a.s.constructionStatus] - STATUS_RANK[b.s.constructionStatus] || byNewest(a, b);
    }
  });
}

export function toPublicRecordView(rec: PublishedRecord) {
  return { ...rec.project, slug: rec.slug, builder: rec.builder, publishedAt: rec.publishedAt?.toISOString() ?? null };
}
export type PublicProjectDetail = ReturnType<typeof toPublicRecordView>;

export { toPublicSnapshot };

export const CONSTRUCTION_LABELS: Record<ProjectDraft["constructionStatus"], string> = {
  UPCOMING: "Upcoming",
  NEW_LAUNCH: "New launch",
  UNDER_CONSTRUCTION: "Under construction",
  READY_TO_MOVE: "Ready to move",
};

export const TYPE_LABELS: Record<ProjectDraft["configurations"][number]["type"], string> = {
  APARTMENT: "Apartments",
  VILLA: "Villas",
  PENTHOUSE: "Penthouses",
  PLOT: "Plots",
  COMMERCIAL: "Commercial",
  TOWNSHIP: "Townships",
};

export const MEDIA_KIND_LABELS: Record<string, string> = {
  PHOTO: "Photograph",
  RENDER: "Architect render",
  ILLUSTRATION: "Illustration",
  VIDEO: "Video",
  FLOOR_PLAN: "Floor plan",
};

export function formatPossession(ym: string | null, status: ProjectDraft["constructionStatus"]): string {
  if (status === "READY_TO_MOVE") return "Ready to move";
  if (!ym) return "Date to be announced";
  const [y, m] = ym.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y!, m! - 1, 1)));
}

export function priceRangeLabel(min: number | null, max: number | null, fmt: (n: number) => string): string {
  if (min === null && max === null) return "Price on request";
  if (min !== null && (max === null || min === max)) return `From ${fmt(min)}`;
  if (min === null) return `Up to ${fmt(max as number)}`;
  return `${fmt(min)} – ${fmt(max as number)}`;
}
