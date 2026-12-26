import type { Metadata } from "next";
import type { SeoFields } from "@/features/seo/schema";
import { isSameSite } from "@/features/seo/checks";
import { siteUrl } from "@/features/public/site";

export function contentMetadata(opts: { path: string; title: string; description: string; seo: SeoFields; type: "article" | "website"; publishedTime?: Date; modifiedTime?: Date; image?: string | null }): Metadata {
  const { seo } = opts;
  const title = seo.title || opts.title;
  const description = seo.description || opts.description;
  const canonical = seo.canonical && isSameSite(seo.canonical, siteUrl()) ? seo.canonical : opts.path;
  const image = seo.ogImage || opts.image || undefined;
  return {
    title,
    description: description || undefined,
    alternates: { canonical },
    robots: seo.noindex ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: {
      title: seo.ogTitle || title,
      description: seo.ogDescription || description || undefined,
      type: opts.type,
      url: canonical,
      ...(image ? { images: [{ url: image }] } : {}),
      ...(opts.type === "article" ? { publishedTime: opts.publishedTime?.toISOString(), modifiedTime: opts.modifiedTime?.toISOString() } : {}),
    },
  };
}
