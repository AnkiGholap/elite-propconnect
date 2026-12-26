import { z } from "zod";

const optionalText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(max).optional());

/** Shape stored in Post.seo, CmsPage.seo and (for localities) AppSetting `cms.locality.<id>`.seo. */
export const seoFieldsSchema = z.object({
  title: optionalText(120),
  description: optionalText(320),
  canonical: optionalText(500),
  ogTitle: optionalText(120),
  ogDescription: optionalText(320),
  ogImage: optionalText(500),
  noindex: z.boolean().default(false),
  approved: z.boolean().default(false),
  approvedBy: z.string().nullish(),
  approvedAt: z.string().nullish(),
});
export type SeoFields = z.infer<typeof seoFieldsSchema>;

export const SEO_TITLE_RANGE = { min: 30, max: 60 } as const;
export const SEO_DESCRIPTION_RANGE = { min: 70, max: 160 } as const;

export function readSeo(raw: unknown): SeoFields {
  const parsed = seoFieldsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : seoFieldsSchema.parse({});
}

export type SeoEntityKind = "post" | "page" | "locality";
