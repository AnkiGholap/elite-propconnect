import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/page";
import { RedirectsManager } from "@/components/seo/redirects-manager";
import { SeoSubnav } from "@/components/seo/subnav";
import { requirePermission } from "@/server/auth/session";
import { listRedirects } from "@/server/services/seo";

export const metadata: Metadata = { title: "Redirects" };
export const dynamic = "force-dynamic";

export default async function RedirectsPage() {
  const actor = await requirePermission("seo:manage", "/admin/seo/redirects");
  const { rules, issues } = await listRedirects(actor);
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "SEO", href: "/admin/seo" }, { label: "Redirects" }]} title="Redirects" description="Send retired URLs to their replacement. Targets must be on this site; loops and duplicates are blocked." />
      <SeoSubnav current="/admin/seo/redirects" />
      <RedirectsManager rules={rules} issues={issues} />
    </>
  );
}
