import { z } from "zod";
import { CONSTRUCTION_STATUSES, PROPERTY_TYPES } from "@/features/projects/schema";

export const SORTS = ["relevance", "newest", "price_asc", "price_desc", "possession"] as const;
export type Sort = (typeof SORTS)[number];
export const SORT_LABELS: Record<Sort, string> = {
  relevance: "Relevance",
  newest: "Newest first",
  price_asc: "Price: low to high",
  price_desc: "Price: high to low",
  possession: "Earliest possession",
};

export const PAGE_SIZE_DEFAULT = 12;
export const PAGE_SIZE_MAX = 50;

const word = z.string().trim().min(1).max(100);
const slugLike = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,99}$/);
const paise = z.coerce.number().int().min(0).max(10_000_000_000_000);
const csv = (item: z.ZodType<string, string>, max: number) =>
  z
    .string()
    .max(2000)
    .transform((s) => s.split(",").map((v) => v.trim()).filter(Boolean))
    .pipe(z.array(item).max(max));

const bbox = z
  .string()
  .max(100)
  .transform((s) => s.split(",").map(Number))
  .pipe(
    z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90), z.number().min(-180).max(180), z.number().min(-90).max(90)]),
  )
  .refine(([w, s, e, n]) => w < e && s < n, "Invalid bounding box");

export const publicSearchShape = {
  q: word.optional(),
  city: word.optional(),
  locality: word.optional(),
  type: z.enum(PROPERTY_TYPES).optional(),
  bedrooms: z.coerce.number().int().min(0).max(12).optional(),
  budgetMin: paise.optional(),
  budgetMax: paise.optional(),
  possession: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  builder: slugLike.optional(),
  amenities: csv(z.string().trim().min(1).max(80), 10).optional(),
  status: z.enum(CONSTRUCTION_STATUSES).optional(),
  bbox: bbox.optional(),
  slugs: csv(slugLike, 3).optional(),
  sort: z.enum(SORTS).optional(),
  cursor: z.string().regex(/^\d{1,6}$/).optional(),
  limit: z.coerce.number().int().min(1).max(PAGE_SIZE_MAX).optional(),
} as const;

export const publicSearchSchema = z.object(publicSearchShape).refine(
  (v) => v.budgetMin === undefined || v.budgetMax === undefined || v.budgetMin <= v.budgetMax,
  { message: "Minimum budget must not exceed maximum budget", path: ["budgetMax"] },
);

export type PublicSearch = z.infer<typeof publicSearchSchema>;
type RawParams = Record<string, string | string[] | undefined> | URLSearchParams;

function entries(input: RawParams): Record<string, string> {
  const out: Record<string, string> = {};
  if (input instanceof URLSearchParams) {
    input.forEach((v, k) => {
      if (!(k in out)) out[k] = v;
    });
    return out;
  }
  for (const [k, v] of Object.entries(input)) {
    const first = Array.isArray(v) ? v[0] : v;
    if (first !== undefined && first !== "") out[k] = first;
  }
  return out;
}

/** Strict parse for API handlers: throws ZodError on any invalid field. */
export function parseSearchStrict(input: RawParams): PublicSearch {
  return publicSearchSchema.parse(entries(input));
}

/** Lenient parse for shareable page URLs: invalid or unknown fields are dropped instead of failing the page. */
export function parseSearchLenient(input: RawParams): PublicSearch {
  const raw = entries(input);
  const out: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(publicSearchShape)) {
    if (raw[key] === undefined) continue;
    const r = (schema as z.ZodType).safeParse(raw[key]);
    if (r.success) out[key] = r.data;
  }
  const v = out as PublicSearch;
  if (v.budgetMin !== undefined && v.budgetMax !== undefined && v.budgetMin > v.budgetMax) delete v.budgetMax;
  return v;
}

/** Canonical URLSearchParams (stable key order, defaults omitted) for sharing and canonicalisation. */
export function serializeSearch(s: PublicSearch, omit: (keyof PublicSearch)[] = []): URLSearchParams {
  const p = new URLSearchParams();
  const skip = new Set<string>(omit);
  const put = (k: string, v: string | number | undefined) => {
    if (v !== undefined && v !== "" && !skip.has(k)) p.set(k, String(v));
  };
  put("q", s.q);
  put("city", s.city);
  put("locality", s.locality);
  put("type", s.type);
  put("bedrooms", s.bedrooms);
  put("budgetMin", s.budgetMin);
  put("budgetMax", s.budgetMax);
  put("possession", s.possession);
  put("builder", s.builder);
  put("amenities", s.amenities?.join(","));
  put("status", s.status);
  put("bbox", s.bbox?.map((n) => Number(n.toFixed(5))).join(","));
  put("slugs", s.slugs?.join(","));
  if (s.sort && s.sort !== "relevance") put("sort", s.sort);
  put("cursor", s.cursor);
  put("limit", s.limit);
  return p;
}

export const FILTER_KEYS = ["q", "city", "locality", "type", "bedrooms", "budgetMin", "budgetMax", "possession", "builder", "amenities", "status", "bbox"] as const;

export const hasActiveFilters = (s: PublicSearch) => FILTER_KEYS.some((k) => s[k] !== undefined);
