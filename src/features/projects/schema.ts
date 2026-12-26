import { z } from "zod";

/**
 * Single source of truth for project content. `Project.draft` stores this shape (editable);
 * `ProjectVersion.snapshot` stores an immutable copy created on submit/approve/publish.
 * Public pages read ONLY the published snapshot, never `draft`, and never `privateTerms`.
 * Money is integer paise. Coordinates are stored only when verified by an editor.
 */

export const PROPERTY_TYPES = ["APARTMENT", "VILLA", "PENTHOUSE", "PLOT", "COMMERCIAL", "TOWNSHIP"] as const;
export const CONSTRUCTION_STATUSES = ["UPCOMING", "NEW_LAUNCH", "UNDER_CONSTRUCTION", "READY_TO_MOVE"] as const;
export const MEDIA_KINDS = ["PHOTO", "RENDER", "ILLUSTRATION", "VIDEO", "FLOOR_PLAN"] as const;

const paise = z.number().int().nonnegative().max(10_000_000_000_000);
const text = (max: number) => z.string().trim().max(max);

export const configurationSchema = z
  .object({
    type: z.enum(PROPERTY_TYPES),
    bedrooms: z.number().int().min(0).max(12).nullable().default(null),
    label: text(80).min(1),
    carpetAreaSqft: z.number().int().positive().max(1_000_000).nullable().default(null),
    priceMinPaise: paise.nullable().default(null),
    priceMaxPaise: paise.nullable().default(null),
  })
  .refine((c) => c.priceMinPaise === null || c.priceMaxPaise === null || c.priceMinPaise <= c.priceMaxPaise, {
    message: "Minimum price must not exceed maximum price",
    path: ["priceMaxPaise"],
  });

export const mediaSchema = z.object({
  storageKey: text(300).min(1),
  kind: z.enum(MEDIA_KINDS),
  alt: text(200).min(1, "Alt text is required"),
  isHero: z.boolean().default(false),
});

export const documentSchema = z.object({
  title: text(120).min(1),
  storageKey: text(300).min(1),
  mimeType: text(100),
  visibility: z.enum(["PUBLIC", "PARTNER", "INTERNAL"]).default("PUBLIC"),
});

export const projectDraftSchema = z.object({
  name: text(140).min(2),
  /** Desired public slug; applied (with a redirect from the old one) when the draft is published. */
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens").max(80).nullish(),
  tagline: text(200).default(""),
  description: text(8000).default(""),
  builderId: z.string().min(1),
  constructionStatus: z.enum(CONSTRUCTION_STATUSES).default("UPCOMING"),
  possessionDate: z.string().regex(/^\d{4}-\d{2}$/, "Use YYYY-MM").nullable().default(null),
  totalAreaAcres: z.number().positive().max(100_000).nullable().default(null),
  location: z.object({
    city: text(80).min(1),
    locality: text(120).min(1),
    state: text(80).min(1),
    pincode: z.string().regex(/^\d{6}$/).nullable().default(null),
    addressLine: text(240).nullable().default(null),
    latitude: z.number().min(-90).max(90).nullable().default(null),
    longitude: z.number().min(-180).max(180).nullable().default(null),
    coordsVerified: z.boolean().default(false),
    landmarks: z.array(z.object({ name: text(120), distanceKm: z.number().nonnegative().max(500) })).max(20).default([]),
  }),
  regulatory: z.object({
    reraNumber: text(60).nullable().default(null),
    reraAuthority: text(120).nullable().default(null),
    reraEvidenceKey: text(300).nullable().default(null),
    disclaimer: text(1500).default(""),
  }),
  pricing: z.object({
    disclaimer: text(600).default("Prices are indicative, exclusive of taxes and charges, and subject to change without notice."),
    updatedAt: z.string().datetime().nullable().default(null),
  }),
  configurations: z.array(configurationSchema).max(40).default([]),
  amenities: z.array(text(80)).max(80).default([]),
  media: z.array(mediaSchema).max(80).default([]),
  documents: z.array(documentSchema).max(30).default([]),
  seo: z.object({
    title: text(70).default(""),
    description: text(170).default(""),
    noindex: z.boolean().default(false),
  }),
  /** Never exposed publicly. Partner-visible fields are listed in `partnerTerms`; commission lives in its own tables. */
  partnerTerms: text(4000).default(""),
  privateNotes: text(4000).default(""),
});

export type ProjectDraft = z.infer<typeof projectDraftSchema>;

/** Fields stripped from a snapshot before it is returned by any public route. */
export const PRIVATE_KEYS = ["partnerTerms", "privateNotes", "documents:non-public"] as const;

export function toPublicSnapshot(s: ProjectDraft) {
  const { partnerTerms: _p, privateNotes: _n, documents, ...rest } = s;
  void _p;
  void _n;
  return { ...rest, documents: documents.filter((d) => d.visibility === "PUBLIC") };
}
export type PublicProject = ReturnType<typeof toPublicSnapshot>;

/** Fields a publish requires beyond the base schema. Returns human-readable blockers. */
export function publishBlockers(s: ProjectDraft): string[] {
  const out: string[] = [];
  if (!s.regulatory.reraNumber) out.push("RERA registration number is required");
  if (!s.regulatory.reraAuthority) out.push("RERA authority is required");
  if (s.configurations.length === 0) out.push("At least one configuration is required");
  if (!s.media.some((m) => m.isHero)) out.push("A hero image is required");
  if (!s.seo.title || !s.seo.description) out.push("SEO title and description are required");
  if (s.location.latitude !== null && !s.location.coordsVerified) out.push("Coordinates must be verified before publishing");
  return out;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}
