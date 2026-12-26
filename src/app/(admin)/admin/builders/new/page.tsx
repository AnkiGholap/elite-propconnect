import type { Metadata } from "next";
import { requirePermission } from "@/server/auth/session";
import { PageHeader, Panel } from "@/components/admin/page";
import { BuilderForm } from "@/components/admin/builder-form";

export const metadata: Metadata = { title: "New builder" };

export default async function NewBuilderPage() {
  await requirePermission("builder:write", "/admin/builders/new");
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Builders", href: "/admin/builders" }, { label: "New" }]} title="New builder" />
      <Panel>
        <BuilderForm canWrite />
      </Panel>
    </>
  );
}
