import { z } from "zod";
import { safeHref } from "./markdown";

export const CMS_KINDS = ["post", "page", "locality"] as const;
export type CmsKind = (typeof CMS_KINDS)[number];

export const KIND_ROUTE: Record<string, CmsKind> = { posts: "post", pages: "page", localities: "locality" };
export const KIND_SEGMENT: Record<CmsKind, string> = { post: "posts", page: "pages", locality: "localities" };
export const KIND_LABEL: Record<CmsKind, { singular: string; plural: string }> = {
  post: { singular: "Blog post", plural: "Blog posts" },
  page: { singular: "Page", plural: "Pages" },
  locality: { singular: "Locality guide", plural: "Locality guides" },
};
export const PUBLIC_PREFIX: Record<CmsKind, string> = { post: "/blog/", page: "/pages/", locality: "/guides/" };

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "Use at least 2 characters")
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Lowercase letters, numbers and single hyphens only");

export const slugFrom = (input: string) =>
  input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => text(max).default("");
const href = z
  .string()
  .trim()
  .max(500)
  .refine((v) => safeHref(v) !== null, "Use a path starting with / or an http(s) URL");

export const postContentSchema = z.object({
  title: text(140).min(3, "Title is required"),
  slug: slugSchema,
  excerpt: optionalText(300),
  body: z.string().max(60_000).default(""),
});
export type PostContent = z.infer<typeof postContentSchema>;

export const SECTION_TYPES = ["hero", "text", "list", "faq", "cta"] as const;
export const sectionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hero"), heading: text(120).min(1, "Heading is required"), subheading: optionalText(300) }),
  z.object({ type: z.literal("text"), heading: optionalText(120), body: z.string().max(20_000).default("") }),
  z.object({ type: z.literal("list"), heading: optionalText(120), items: z.array(text(200).min(1)).max(20).default([]) }),
  z.object({
    type: z.literal("faq"),
    heading: optionalText(120),
    items: z.array(z.object({ question: text(200).min(1), answer: text(2000).min(1) })).max(20).default([]),
  }),
  z.object({ type: z.literal("cta"), heading: text(120).min(1, "Heading is required"), body: optionalText(300), label: text(40).min(1, "Label is required"), href }),
]);
export type Section = z.infer<typeof sectionSchema>;

export const pageContentSchema = z.object({
  title: text(140).min(3, "Title is required"),
  slug: slugSchema,
  sections: z.array(sectionSchema).max(30).default([]),
});
export type PageContent = z.infer<typeof pageContentSchema>;

const coord = (min: number, max: number) =>
  z.preprocess((v) => (v === "" || v === undefined ? null : v), z.coerce.number().min(min).max(max).nullable());

export const localityContentSchema = z.object({
  city: text(60).min(2, "City is required"),
  name: text(80).min(2, "Locality name is required"),
  slug: slugSchema,
  summary: z.string().trim().max(4000).default(""),
  gettingAround: z.string().trim().max(6000).default(""),
  livingHere: z.string().trim().max(6000).default(""),
  amenitiesAndSchools: z.string().trim().max(6000).default(""),
  investmentNotes: z.string().trim().max(6000).default(""),
  bestFor: z.array(text(60).min(1)).max(8).default([]),
  sourcesNote: optionalText(500),
  heroImageKey: z
    .string()
    .trim()
    .max(300)
    .regex(/^public\/[A-Za-z0-9._/-]+$/, "Choose an uploaded public image")
    .refine((v) => !v.includes(".."), "Invalid image key")
    .nullable()
    .default(null),
  heroAlt: optionalText(200),
  latitude: coord(-90, 90).default(null),
  longitude: coord(-180, 180).default(null),
});
export type LocalityContent = z.infer<typeof localityContentSchema>;

export type CmsContent = PostContent | PageContent | LocalityContent;
export const CONTENT_SCHEMA = { post: postContentSchema, page: pageContentSchema, locality: localityContentSchema } as const;

export const LOCALITY_GUIDE_FIELDS = ["gettingAround", "livingHere", "amenitiesAndSchools", "investmentNotes"] as const;

const itemId = z.string().trim().min(1).max(40);
const navLink = z.object({ label: text(40).min(1), href });
const isoOrNull = z.preprocess((v) => (v === "" ? null : v), z.string().datetime({ offset: true }).nullable().default(null));

export const siteContentSchema = z.object({
  home: z
    .object({
      heroTitle: optionalText(120),
      heroSubtitle: optionalText(300),
      featuredProjectIds: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
    })
    .default({ heroTitle: "", heroSubtitle: "", featuredProjectIds: [] }),
  banners: z
    .array(
      z.object({
        id: itemId,
        text: text(200).min(1),
        href: z.preprocess((v) => (v === "" ? undefined : v), href.optional()),
        tone: z.enum(["info", "notice", "success"]).default("info"),
        active: z.boolean().default(true),
        startsAt: isoOrNull,
        endsAt: isoOrNull,
      }),
    )
    .max(5)
    .default([]),
  nav: z.object({ header: z.array(navLink).max(8).default([]), footer: z.array(navLink).max(12).default([]) }).default({ header: [], footer: [] }),
  testimonials: z
    .array(
      z.object({
        id: itemId,
        quote: text(500).min(1),
        author: text(80).min(1),
        role: optionalText(80),
        consentRecorded: z.boolean().default(false),
        consentNote: optionalText(200),
        published: z.boolean().default(false),
      }),
    )
    .max(20)
    .default([]),
});
export type SiteContent = z.infer<typeof siteContentSchema>;
export const emptySiteContent = (): SiteContent => siteContentSchema.parse({});

export const faqInputSchema = z.object({
  question: text(300).min(5, "Question is required"),
  answer: text(4000).min(5, "Answer is required"),
  published: z.boolean().default(false),
});
export type FaqInput = z.infer<typeof faqInputSchema>;
