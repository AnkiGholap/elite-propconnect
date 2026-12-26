import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { getBuilder } from "@/server/services/builders";
import { HttpError } from "@/server/security/api";
import { PageHeader, Panel } from "@/components/admin/page";
import { BuilderForm, ContactsPanel } from "@/components/admin/builder-form";
import { Badge } from "@/components/ui/status";

export const metadata: Metadata = { title: "Builder" };

export default async function BuilderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("builder:read", `/admin/builders/${id}`);
  const builder = await getBuilder(actor, id).catch((e) => {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  });
  const canWrite = can(actor, "builder:write");

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Builders", href: "/admin/builders" }, { label: builder.name }]}
        title={builder.name}
        description={`${builder._count.projects} project${builder._count.projects === 1 ? "" : "s"}`}
        actions={builder.active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}
      />
      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Panel title="Profile">
          <BuilderForm
            canWrite={canWrite}
            initial={{
              id: builder.id,
              name: builder.name,
              description: builder.description ?? "",
              website: builder.website ?? "",
              reraNumber: builder.reraNumber ?? "",
              logoKey: builder.logoKey,
              authorizationEvidenceKey: builder.authorizationEvidenceKey,
              active: builder.active,
            }}
          />
        </Panel>
        <Panel title="Contacts">
          <ContactsPanel builderId={builder.id} canWrite={canWrite} contacts={builder.contacts} />
        </Panel>
      </div>
    </>
  );
}
