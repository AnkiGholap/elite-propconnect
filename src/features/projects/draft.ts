import { z } from "zod";
import {
  CONSTRUCTION_STATUSES,
  MEDIA_KINDS,
  PROPERTY_TYPES,
  projectDraftSchema,
  publishBlockers,
  toPublicSnapshot,
  type ProjectDraft,
} from "./schema";

const s = (max: number) => z.string().trim().max(max);
const nullableNum = (schema: z.ZodNumber) => schema.nullable().default(null);

/**
 * Editing model for work-in-progress drafts. Same shape as `projectDraftSchema` but tolerant of
 * incomplete content so editors can save early; completeness is enforced by `validateDraft`.
 */
export const draftInputSchema = z.object({
  name: s(140).min(2, "Name must be at least 2 characters"),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens").max(80).nullish(),
  tagline: s(200).default(""),
  description: s(8000).default(""),
  builderId: z.string().min(1),
  constructionStatus: z.enum(CONSTRUCTION_STATUSES).default("UPCOMING"),
  possessionDate: z.string().regex(/^\d{4}-\d{2}$/, "Use YYYY-MM").nullable().default(null),
  totalAreaAcres: nullableNum(z.number().positive().max(100_000)),
  location: z
    .object({
      city: s(80).default(""),
      locality: s(120).default(""),
      state: s(80).default(""),
      pincode: z.string().regex(/^\d{6}$/, "Pincode must be 6 digits").nullable().default(null),
      addressLine: s(240).nullable().default(null),
      latitude: nullableNum(z.number().min(-90).max(90)),
      longitude: nullableNum(z.number().min(-180).max(180)),
      coordsVerified: z.boolean().default(false),
      landmarks: z.array(z.object({ name: s(120), distanceKm: z.number().nonnegative().max(500) })).max(20).default([]),
    })
    .prefault({}),
  regulatory: z
    .object({
      reraNumber: s(60).nullable().default(null),
      reraAuthority: s(120).nullable().default(null),
      reraEvidenceKey: s(300).nullable().default(null),
      disclaimer: s(1500).default(""),
    })
    .prefault({}),
  pricing: z
    .object({
      disclaimer: s(600).default("Prices are indicative, exclusive of taxes and charges, and subject to change without notice."),
      updatedAt: z.string().datetime().nullable().default(null),
    })
    .prefault({}),
  configurations: z
    .array(
      z.object({
        type: z.enum(PROPERTY_TYPES),
        bedrooms: z.number().int().min(0).max(12).nullable().default(null),
        label: s(80).default(""),
        carpetAreaSqft: z.number().int().positive().max(1_000_000).nullable().default(null),
        priceMinPaise: z.number().int().nonnegative().max(10_000_000_000_000).nullable().default(null),
        priceMaxPaise: z.number().int().nonnegative().max(10_000_000_000_000).nullable().default(null),
      }),
    )
    .max(40)
    .default([]),
  amenities: z.array(s(80).min(1)).max(80).default([]),
  media: z
    .array(
      z.object({
        storageKey: s(300).min(1),
        kind: z.enum(MEDIA_KINDS),
        alt: s(200).default(""),
        isHero: z.boolean().default(false),
      }),
    )
    .max(80)
    .default([]),
  documents: z
    .array(
      z.object({
        title: s(120).default(""),
        storageKey: s(300).min(1),
        mimeType: s(100).default("application/octet-stream"),
        visibility: z.enum(["PUBLIC", "PARTNER", "INTERNAL"]).default("PUBLIC"),
      }),
    )
    .max(30)
    .default([]),
  seo: z
    .object({ title: s(70).default(""), description: s(170).default(""), noindex: z.boolean().default(false) })
    .prefault({}),
  partnerTerms: s(4000).default(""),
  privateNotes: s(4000).default(""),
});

export type DraftInput = z.infer<typeof draftInputSchema>;

export function emptyDraft(builderId: string, name: string, slug: string | null = null): DraftInput {
  return draftInputSchema.parse({ name, builderId, slug });
}

/** Reads a stored draft, applying defaults for fields added after it was written. */
export function normalizeDraft(raw: unknown): DraftInput {
  const parsed = draftInputSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Stored project draft is corrupt");
  return parsed.data;
}

export type ValidationIssue = { path: string; message: string };
export type DraftValidation = { valid: boolean; issues: ValidationIssue[]; blockers: string[]; publishable: boolean };

/** Full completeness check (strict schema) plus publish-only blockers. */
export function validateDraft(draft: DraftInput): DraftValidation {
  const strict = projectDraftSchema.safeParse(draft);
  if (!strict.success) {
    return {
      valid: false,
      issues: strict.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      blockers: [],
      publishable: false,
    };
  }
  const blockers = publishBlockers(strict.data);
  return { valid: true, issues: [], blockers, publishable: blockers.length === 0 };
}

export function parseStrict(draft: unknown): ProjectDraft {
  return projectDraftSchema.parse(draft);
}

export type Audience = "PUBLIC" | "PARTNER" | "ADMIN";
export const AUDIENCES: Audience[] = ["PUBLIC", "PARTNER", "ADMIN"];

/** What each audience may see. Public reuses the shared stripping function. */
export function previewFor(audience: Audience, draft: ProjectDraft) {
  if (audience === "ADMIN") return draft;
  if (audience === "PARTNER") {
    const { privateNotes: _n, documents, ...rest } = draft;
    void _n;
    return { ...rest, documents: documents.filter((d) => d.visibility !== "INTERNAL") };
  }
  return toPublicSnapshot(draft);
}

function stable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([, x]) => x !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, x]) => [k, stable(x)]),
    );
  }
  return v;
}

/** Order-insensitive content equality used to detect unpublished changes. */
export const sameContent = (a: unknown, b: unknown) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));

/** Storage-bucket rules: public content may only reference the public bucket and private files must stay private. */
export function assetKeyIssues(d: DraftInput): Record<string, string> {
  const out: Record<string, string> = {};
  d.media.forEach((m, i) => {
    if (!m.storageKey.startsWith("public/")) out[`media.${i}.storageKey`] = "Media must be stored in the public bucket";
  });
  d.documents.forEach((doc, i) => {
    const wantsPublic = doc.visibility === "PUBLIC";
    if (wantsPublic !== doc.storageKey.startsWith("public/") || (!wantsPublic && !doc.storageKey.startsWith("private/"))) {
      out[`documents.${i}.storageKey`] = wantsPublic ? "Public documents must be uploaded as public" : "Partner/internal documents must be stored privately";
    }
  });
  const rera = d.regulatory.reraEvidenceKey;
  if (rera && !rera.startsWith("private/")) out["regulatory.reraEvidenceKey"] = "RERA evidence must be stored privately";
  return out;
}
