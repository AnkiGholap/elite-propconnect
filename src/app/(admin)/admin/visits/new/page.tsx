import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/auth/session";
import { listLeadOptionsStaff, listProjectOptions } from "@/server/services/visits";
import { PageHeader } from "@/components/admin/page";
import { VisitRequestForm } from "@/components/visits/visit-request-form";
import { Field } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { one } from "@/features/partners/page-utils";

export const metadata: Metadata = { title: "Request a visit" };
export const dynamic = "force-dynamic";

export default async function NewVisitPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const actor = await requirePermission("visit:manage", "/admin/visits/new");
  const q = one(sp.q)?.slice(0, 80) ?? "";
  const [leads, projects] = await Promise.all([listLeadOptionsStaff(actor, q), listProjectOptions(actor)]);
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Site visits", href: "/admin/visits" }, { label: "Request" }]} title="Request a visit" description="Raise a site visit for a lead you can access. You can schedule it once it is requested." />
      <form role="search" className="mb-6 flex max-w-xl items-end gap-3">
        <Field name="q" label="Find a lead by name or phone" defaultValue={q} className="flex-1" />
        <Button type="submit" variant="outline">Search</Button>
        {q && <Link href="/admin/visits/new" className="min-h-11 content-center text-sm underline">Clear</Link>}
      </form>
      <VisitRequestForm base="/api/admin" leads={leads.map((l) => ({ id: l.id, name: l.name }))} projects={projects} redirectTo="/admin/visits" />
    </>
  );
}
