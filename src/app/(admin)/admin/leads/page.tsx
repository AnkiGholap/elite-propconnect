import type { Metadata } from "next";
import { PageHeader, Pagination } from "@/components/admin/page";
import { EmptyState, ErrorState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { LEAD_STATUSES, LEAD_STATUS_LABEL } from "@/features/crm/status";
import { can } from "@/server/permissions";
import { leadFilterOptions, listLeadsAdmin, parseLeadFilters } from "@/server/services/crm-admin";
import { requireLeadAccess } from "@/components/admin/crm/guards";
import { LeadsTable } from "@/components/admin/crm/leads-table";
import { SavedFilters } from "@/components/admin/crm/saved-filters";
import { inputClass, sourceLabel } from "@/components/admin/crm/shared-utils";
import Link from "next/link";

export const metadata: Metadata = { title: "Leads" };

type SP = Promise<Record<string, string | string[] | undefined>>;
const SOURCES = ["WEBSITE", "PARTNER", "META_LEAD_FORM", "GOOGLE_ADS", "WHATSAPP", "REFERRAL_LINK", "MANUAL", "IMPORT"];
const dateInput = (d?: Date) => (d ? d.toISOString().slice(0, 10) : "");

export default async function LeadsPage({ searchParams }: { searchParams: SP }) {
  const actor = await requireLeadAccess("/admin/leads");
  const filters = parseLeadFilters(await searchParams);
  const scopedToOwn = !can(actor, "lead:read:all");

  const [options, data] = await Promise.all([leadFilterOptions(actor), listLeadsAdmin(actor, filters).catch(() => null)]);

  const base = new URLSearchParams();
  const set = (k: string, v?: string) => v && base.set(k, v);
  set("status", filters.status);
  set("source", filters.source);
  set("assigneeId", filters.assigneeId);
  set("partnerId", filters.partnerId);
  set("projectId", filters.projectId);
  set("from", dateInput(filters.from));
  set("to", dateInput(filters.to));
  set("q", filters.q);
  const current = base.toString();
  const hrefFor = (p: number) => {
    const u = new URLSearchParams(base);
    u.set("page", String(p));
    return `/admin/leads?${u}`;
  };
  const exportFilters = Object.fromEntries(base.entries());

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Leads" }]}
        title="Leads"
        description={scopedToOwn ? "Leads assigned to you." : "Every lead across website, partners and campaigns."}
        actions={can(actor, "lead:dispute") ? <Link href="/admin/disputes" className={buttonClass({ variant: "outline" })}>Ownership disputes</Link> : undefined}
      />

      <form method="get" role="search" aria-label="Filter leads" className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1.5 text-sm font-medium"><span>Search</span><input name="q" defaultValue={filters.q ?? ""} placeholder="Name, email or phone" className={inputClass} /></label>
        <label className="space-y-1.5 text-sm font-medium">
          <span>Status</span>
          <select name="status" defaultValue={filters.status ?? ""} className={inputClass}>
            <option value="">All</option>
            {LEAD_STATUSES.map((s) => <option key={s} value={s}>{LEAD_STATUS_LABEL[s]}</option>)}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          <span>Source</span>
          <select name="source" defaultValue={filters.source ?? ""} className={inputClass}>
            <option value="">All</option>
            {SOURCES.map((s) => <option key={s} value={s}>{sourceLabel(s)}</option>)}
          </select>
        </label>
        {!scopedToOwn && (
          <label className="space-y-1.5 text-sm font-medium">
            <span>Assignee</span>
            <select name="assigneeId" defaultValue={filters.assigneeId ?? ""} className={inputClass}>
              <option value="">Anyone</option>
              <option value="unassigned">Unassigned</option>
              {options.executives.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </label>
        )}
        {options.partners.length > 0 && (
          <label className="space-y-1.5 text-sm font-medium">
            <span>Partner</span>
            <select name="partnerId" defaultValue={filters.partnerId ?? ""} className={inputClass}>
              <option value="">Any</option>
              {options.partners.map((p) => <option key={p.id} value={p.id}>{p.companyName}</option>)}
            </select>
          </label>
        )}
        {options.projects.length > 0 && (
          <label className="space-y-1.5 text-sm font-medium">
            <span>Project</span>
            <select name="projectId" defaultValue={filters.projectId ?? ""} className={inputClass}>
              <option value="">Any</option>
              {options.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        <label className="space-y-1.5 text-sm font-medium"><span>Created from</span><input type="date" name="from" defaultValue={dateInput(filters.from)} className={inputClass} /></label>
        <label className="space-y-1.5 text-sm font-medium"><span>Created to</span><input type="date" name="to" defaultValue={dateInput(filters.to)} className={inputClass} /></label>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
          <button type="submit" className={buttonClass()}>Apply filters</button>
          {current && <Link href="/admin/leads" className={buttonClass({ variant: "ghost" })}>Clear</Link>}
        </div>
      </form>
      <SavedFilters basePath="/admin/leads" current={current} />

      {data === null ? (
        <ErrorState message="Leads could not be loaded. Reload the page or try again shortly." />
      ) : data.items.length === 0 ? (
        <EmptyState title="No leads found" body={current ? "No lead matches these filters. Try clearing some." : scopedToOwn ? "No leads are assigned to you yet." : "Leads from the website and partners appear here."} />
      ) : (
        <>
          <LeadsTable
            total={data.total}
            canAssign={can(actor, "lead:assign")}
            canExport={can(actor, "lead:export") && can(actor, "lead:read:all")}
            executives={options.executives}
            exportFilters={exportFilters}
            rows={data.items.map((l) => ({
              id: l.id, name: l.name, phone: l.phone, email: l.email, status: l.status, source: l.source, score: l.score,
              assigneeName: l.assigneeName, partnerName: l.ownerPartner?.companyName ?? null, interests: l._count.interests, createdAt: l.createdAt.toISOString(),
            }))}
          />
          <Pagination page={data.page} pageCount={data.pageCount} total={data.total} hrefFor={hrefFor} />
        </>
      )}
    </>
  );
}
