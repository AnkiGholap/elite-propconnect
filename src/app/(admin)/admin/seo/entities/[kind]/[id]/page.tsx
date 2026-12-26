import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/page";
import { EntitySeoEditor } from "@/components/seo/entity-editor";
import { Notice } from "@/components/ui/status";
import { siteUrl } from "@/features/public/site";
import type { SeoEntityKind } from "@/features/seo/schema";
import { requirePermission } from "@/server/auth/session";
import { HttpError } from "@/server/security/api";
import { getSeoEntity } from "@/server/services/seo";

export const metadata: Metadata = { title: "Edit page SEO" };
export const dynamic = "force-dynamic";

const KINDS = new Set(["post", "page", "locality"]);

export default async function SeoEntityPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  const actor = await requirePermission("seo:manage", `/admin/seo/entities/${kind}/${id}`);
  if (!KINDS.has(kind)) notFound();
  const entity = await getSeoEntity(actor, kind as SeoEntityKind, id).catch((e) => {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  });

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "SEO", href: "/admin/seo" }, { label: "Page SEO", href: "/admin/seo/entities" }, { label: entity.title }]}
        title={entity.title}
        description={`${entity.path} · ${entity.status.replace("_", " ").toLowerCase()}`}
      />
      {entity.status !== "PUBLISHED" && <div className="mb-4"><Notice tone="warning">This entry is not published, so these fields are not public yet.</Notice></div>}
      <EntitySeoEditor kind={entity.kind} id={entity.id} entityTitle={entity.title} siteUrl={siteUrl()} initial={entity.seo} />
    </>
  );
}
