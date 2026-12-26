import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Markdown } from "@/components/cms/markdown";
import { JsonLd, breadcrumbLd } from "@/components/public/json-ld";
import { PageHeader } from "@/components/public/section";
import { contentMetadata } from "@/features/cms/meta";
import { siteUrl } from "@/features/public/site";
import { formatDateIST } from "@/lib/format";
import { getPublishedPost } from "@/server/services/cms";

type Props = { params: Promise<{ slug: string }> };
const load = cache((slug: string) => getPublishedPost(slug));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await load((await params).slug);
  if (!post) return { title: "Article not found", robots: { index: false } };
  return contentMetadata({ path: `/blog/${post.slug}`, title: post.title, description: post.excerpt, seo: post.seo, type: "article", publishedTime: post.publishedAt, modifiedTime: post.updatedAt });
}

export default async function BlogPostPage({ params }: Props) {
  const post = await load((await params).slug);
  if (!post) notFound();
  const base = siteUrl();
  const url = `${base}/blog/${post.slug}`;
  return (
    <>
      <PageHeader title={post.title} intro={post.excerpt || undefined} crumbs={[{ href: "/", label: "Home" }, { href: "/blog", label: "Blog" }, { label: post.title }]} />
      <article className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <p className="mb-8 text-sm text-muted">
          Published <time dateTime={post.publishedAt.toISOString()}>{formatDateIST(post.publishedAt)}</time>
          {post.updatedAt.getTime() - post.publishedAt.getTime() > 86_400_000 && (
            <> · Updated <time dateTime={post.updatedAt.toISOString()}>{formatDateIST(post.updatedAt)}</time></>
          )}
        </p>
        <Markdown source={post.body} />
      </article>
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "Article",
            headline: post.title,
            description: post.seo.description || post.excerpt || undefined,
            datePublished: post.publishedAt.toISOString(),
            dateModified: post.updatedAt.toISOString(),
            mainEntityOfPage: url,
            publisher: { "@type": "Organization", name: "ElitePropConnect", url: base },
          },
          breadcrumbLd(base, [{ name: "Home", path: "/" }, { name: "Blog", path: "/blog" }, { name: post.title, path: `/blog/${post.slug}` }]),
        ]}
      />
    </>
  );
}
