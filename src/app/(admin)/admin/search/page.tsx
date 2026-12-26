import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Panel } from "@/components/admin/page";
import { EmptyState, ErrorState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { globalSearch, type SearchHit } from "@/server/services/search";
import { requireStaff } from "@/components/admin/crm/guards";
import { inputClass } from "@/components/admin/crm/shared-utils";

export const metadata: Metadata = { title: "Search" };

type SP = Promise<{ q?: string }>;

function Section({ title, hits }: { title: string; hits: SearchHit[] }) {
  if (hits.length === 0) return null;
  return (
    <Panel title={title}>
      <ul className="divide-y divide-border">
        {hits.map((h) => (
          <li key={h.id}>
            <Link href={h.href} className="block py-2.5 hover:bg-surface-2/60">
              <span className="block font-medium underline-offset-2 hover:underline">{h.title}</span>
              <span className="block text-xs text-muted">{h.subtitle}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export default async function SearchPage({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("/admin/search");
  const q = ((await searchParams).q ?? "").trim().slice(0, 80);
  const results = q.length >= 2 ? await globalSearch(actor, q).catch(() => null) : undefined;
  const total = results ? results.projects.length + results.leads.length + results.partners.length : 0;

  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Search" }]} title="Search" description="Leads, partners and projects you have access to." />
      <form method="get" role="search" className="mb-6 flex flex-wrap items-end gap-3">
        <label className="space-y-1.5 text-sm font-medium"><span>Search</span><input name="q" defaultValue={q} autoFocus className={`${inputClass} w-80 max-w-full`} /></label>
        <button type="submit" className={buttonClass()}>Search</button>
      </form>
      {results === undefined ? (
        <EmptyState title="Start typing" body="Enter at least two characters: a name, phone number, email, company or project." />
      ) : results === null ? (
        <ErrorState message="Search failed. Try again." />
      ) : total === 0 ? (
        <EmptyState title={`No matches for “${q}”`} body="Check the spelling, or search by phone digits or email." />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <Section title="Leads" hits={results.leads} />
          <Section title="Partners" hits={results.partners} />
          <Section title="Projects" hits={results.projects} />
        </div>
      )}
    </>
  );
}
