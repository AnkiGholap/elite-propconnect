import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Badge, EmptyState } from "@/components/ui/status";
import { PageHeader } from "@/components/partner/ui";
import { one } from "@/features/partners/page-utils";
import { CONSTRUCTION_LABEL, priceRange } from "@/features/partners/format";
import { requirePartner } from "@/server/auth/session";
import { listPartnerProjects } from "@/server/services/partners";

export const metadata: Metadata = { title: "Projects" };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = one(sp.q)?.slice(0, 80) ?? "";
  const actor = await requirePartner();
  const projects = await listPartnerProjects(actor, { q });

  return (
    <>
      <PageHeader title="Projects" intro="Published projects you can register leads for, with partner terms and downloads." />
      <form role="search" className="mb-6 flex max-w-xl items-end gap-3">
        <Field name="q" label="Search by name or locality" defaultValue={q} className="flex-1" />
        <Button type="submit" variant="outline">Search</Button>
      </form>
      {projects.length === 0 ? (
        <EmptyState title={q ? "No matching projects" : "No projects published yet"} body={q ? "Try a different name or locality." : "Projects appear here once the team publishes them."} />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => (
            <li key={p.id} className="flex flex-col border border-border bg-surface p-5">
              <Badge tone="info">{CONSTRUCTION_LABEL[p.constructionStatus] ?? p.constructionStatus}</Badge>
              <h2 className="mt-3 font-display text-2xl leading-tight">
                <Link href={`/partner/projects/${p.id}`} className="hover:underline">{p.name}</Link>
              </h2>
              <p className="text-sm text-muted">{p.location.locality}, {p.location.city}</p>
              <p className="mt-4 font-display text-xl">{priceRange(p.configurations)}</p>
              <p className="text-sm text-muted">{p.configurations.map((c) => c.label).join(" · ") || "Configurations to be announced"}</p>
              {p.partnerTerms && <p className="mt-3 text-xs uppercase tracking-wider text-bronze">Partner terms available</p>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
