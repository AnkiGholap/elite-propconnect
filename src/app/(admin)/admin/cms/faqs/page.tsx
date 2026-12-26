import type { Metadata } from "next";
import { requirePermission } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listFaqs } from "@/server/services/cms";
import { PageHeader } from "@/components/admin/page";
import { FaqManager } from "@/components/cms/faq-manager";

export const metadata: Metadata = { title: "FAQs" };

export default async function FaqsAdminPage() {
  const actor = await requirePermission("cms:write", "/admin/cms/faqs");
  const faqs = await listFaqs(actor);
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Content", href: "/admin/cms" }, { label: "FAQs" }]} title="FAQs" description="Order controls the public FAQ page. Publishing, hiding and deleting need the publish permission." />
      <FaqManager faqs={faqs.map(({ id, question, answer, published }) => ({ id, question, answer, published }))} canPublish={can(actor, "cms:publish")} />
    </>
  );
}
