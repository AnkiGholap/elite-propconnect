import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/session";
import { PageHeader } from "@/components/admin/page";
import { EntityEditor } from "@/components/cms/entity-editor";
import { blankContent } from "@/features/cms/blank";
import { KIND_LABEL, KIND_ROUTE } from "@/features/cms/schema";

export const metadata: Metadata = { title: "New content" };

export default async function NewCmsPage({ params }: { params: Promise<{ kind: string }> }) {
  const { kind: seg } = await params;
  const kind = KIND_ROUTE[seg];
  if (!kind) notFound();
  await requirePermission("cms:write", `/admin/cms/${seg}/new`);
  const label = KIND_LABEL[kind];
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Content", href: "/admin/cms" }, { label: label.plural, href: `/admin/cms/${seg}` }, { label: "New" }]} title={`New ${label.singular.toLowerCase()}`} />
      <EntityEditor kind={kind} initial={blankContent(kind)} />
    </>
  );
}
