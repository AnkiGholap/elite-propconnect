import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/ui/status";
import { PageHeader, Section } from "@/components/public/section";
import { buttonClass } from "@/components/ui/button";
import { formatDateIST } from "@/lib/format";
import { listPublishedPosts } from "@/server/services/cms";

type Props = { searchParams: Promise<{ page?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const page = Math.max(1, Math.floor(Number((await searchParams).page)) || 1);
  return {
    title: "Property insights and guides",
    description: "Practical, plain-language guides for people researching homes, builders and neighbourhoods.",
    alternates: { canonical: page > 1 ? `/blog?page=${page}` : "/blog" },
  };
}

export default async function BlogIndexPage({ searchParams }: Props) {
  const page = Math.max(1, Math.floor(Number((await searchParams).page)) || 1);
  const data = await listPublishedPosts(page);
  return (
    <>
      <PageHeader title="Insights and guides" intro="Practical, plain-language reading for people researching homes, builders and neighbourhoods." crumbs={[{ href: "/", label: "Home" }, { label: "Blog" }]} />
      <Section id="posts" title="Latest articles">
        {data.items.length === 0 ? (
          <EmptyState title="No articles published yet" body="New guides will appear here once they have been reviewed and published." />
        ) : (
          <ul className="grid gap-px border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {data.items.map((p) => (
              <li key={p.slug} className="bg-surface">
                <article className="flex h-full flex-col gap-2 p-6">
                  <time dateTime={p.publishedAt.toISOString()} className="text-xs uppercase tracking-[0.18em] text-bronze">{formatDateIST(p.publishedAt)}</time>
                  <h3 className="font-display text-2xl leading-snug">
                    <Link href={`/blog/${p.slug}`} className="underline-offset-4 hover:underline">{p.title}</Link>
                  </h3>
                  {p.excerpt && <p className="text-muted">{p.excerpt}</p>}
                </article>
              </li>
            ))}
          </ul>
        )}
        {data.pageCount > 1 && (
          <nav aria-label="Pagination" className="mt-8 flex items-center justify-between gap-3 text-sm">
            <p className="text-muted">Page {Math.min(page, data.pageCount)} of {data.pageCount}</p>
            <div className="flex gap-2">
              {page > 1 && <Link rel="prev" className={buttonClass({ variant: "outline", size: "sm" })} href={page === 2 ? "/blog" : `/blog?page=${page - 1}`}>Previous</Link>}
              {page < data.pageCount && <Link rel="next" className={buttonClass({ variant: "outline", size: "sm" })} href={`/blog?page=${page + 1}`}>Next</Link>}
            </div>
          </nav>
        )}
      </Section>
    </>
  );
}
