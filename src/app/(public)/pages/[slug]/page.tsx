import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Sections } from "@/components/cms/sections";
import { JsonLd, breadcrumbLd } from "@/components/public/json-ld";
import { PageHeader } from "@/components/public/section";
import { contentMetadata } from "@/features/cms/meta";
import { siteUrl } from "@/features/public/site";
import { getPublishedPage } from "@/server/services/cms";

type Props = { params: Promise<{ slug: string }> };
const load = cache((slug: string) => getPublishedPage(slug));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = await load((await params).slug);
  if (!page) return { title: "Page not found", robots: { index: false } };
  const lead = page.sections.find((s) => s.type === "hero");
  return contentMetadata({ path: `/pages/${page.slug}`, title: page.title, description: lead && lead.type === "hero" ? lead.subheading : "", seo: page.seo, type: "website" });
}

export default async function CmsPageView({ params }: Props) {
  const page = await load((await params).slug);
  if (!page) notFound();
  return (
    <>
      <PageHeader title={page.title} crumbs={[{ href: "/", label: "Home" }, { label: page.title }]} />
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <Sections sections={page.sections} />
      </div>
      <JsonLd data={breadcrumbLd(siteUrl(), [{ name: "Home", path: "/" }, { name: page.title, path: `/pages/${page.slug}` }])} />
    </>
  );
}
