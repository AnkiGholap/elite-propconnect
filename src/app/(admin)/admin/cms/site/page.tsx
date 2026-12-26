import type { Metadata } from "next";
import { requirePermission } from "@/server/auth/session";
import { getSiteAdmin } from "@/server/services/cms";
import { PageHeader } from "@/components/admin/page";
import { SiteEditor } from "@/components/cms/site-editor";

export const metadata: Metadata = { title: "Site content" };

export default async function SiteContentPage() {
  const actor = await requirePermission("cms:write", "/admin/cms/site");
  const s = await getSiteAdmin(actor);
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Content", href: "/admin/cms" }, { label: "Site content" }]} title="Site content" description="Homepage copy, banners, navigation and testimonials. Changes stay private until a second person publishes them." />
      <SiteEditor draft={s.draft} hasDraft={s.hasDraft} hasLive={!!s.live} history={s.history} can={s.can} />
    </>
  );
}
