import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/auth/session";
import { listBuilderOptions } from "@/server/services/builders";
import { PageHeader, Panel } from "@/components/admin/page";
import { NewProjectForm } from "@/components/admin/new-project-form";
import { EmptyState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { can } from "@/server/permissions";

export const metadata: Metadata = { title: "New project" };

export default async function NewProjectPage() {
  const actor = await requirePermission("project:write", "/admin/projects/new");
  const builders = await listBuilderOptions(actor, true);
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Projects", href: "/admin/projects" }, { label: "New" }]} title="New project" description="Choose the builder and name. You can complete the details in the next step." />
      <Panel>
        {builders.length === 0 ? (
          <EmptyState
            title="No active builders"
            body="A project needs an active builder."
            action={can(actor, "builder:write") ? <Link href="/admin/builders/new" className={buttonClass()}>Add a builder</Link> : undefined}
          />
        ) : (
          <NewProjectForm builders={builders} />
        )}
      </Panel>
    </>
  );
}
