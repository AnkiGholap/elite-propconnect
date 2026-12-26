import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/session";
import { getEntity } from "@/server/services/cms";
import { HttpError } from "@/server/security/api";
import { PageHeader } from "@/components/admin/page";
import { EntityEditor } from "@/components/cms/entity-editor";
import { KIND_LABEL, KIND_ROUTE, type LocalityContent, type PageContent, type PostContent } from "@/features/cms/schema";

export const metadata: Metadata = { title: "Edit content" };

export default async function EditCmsPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind: seg, id } = await params;
  const kind = KIND_ROUTE[seg];
  if (!kind) notFound();
  const actor = await requirePermission("cms:write", `/admin/cms/${seg}/${id}`);
  const d = await getEntity(actor, kind, id).catch((e: unknown) => {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  });
  const w = d.working as PostContent | PageContent | LocalityContent;
  const title = "title" in w ? w.title : `${w.name}, ${w.city}`;
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Content", href: "/admin/cms" }, { label: KIND_LABEL[kind].plural, href: `/admin/cms/${seg}` }, { label: title }]} title={title} />
      <EntityEditor
        kind={kind}
        id={id}
        initial={w}
        workflow={{ status: d.status, workingState: d.workingState, hasPending: d.hasPending, checklist: d.checklist, revisions: d.revisions, can: d.can, publicPath: d.publicPath, seoApproved: d.seo.approved }}
      />
    </>
  );
}
