import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/auth/session";
import { getReport, reportFilterOptions } from "@/server/services/finance-reports";
import { PageHeader, Panel } from "@/components/admin/page";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { exactInr } from "@/components/bookings/status";
import { BOOKING_LABEL, CLAIM_LABEL, VISIT_LABEL } from "@/features/bookings/labels";
import { LEAD_STATUS_LABEL, type LeadStatusValue } from "@/features/crm/status";
import { REPORT_SOURCES, parseReportFilters } from "@/features/finance/filters";
import { formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

const pct = (v: number | null) => (v === null ? "No data" : `${v}%`);
const SOURCE_LABEL = (s: string) => s.replaceAll("_", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());

function Stat({ label, value, note }: { label: string; value: React.ReactNode; note?: string }) {
  return (
    <div className="border border-border bg-surface p-4">
      <dt className="text-xs uppercase tracking-wider text-muted">{label}</dt>
      <dd className="mt-1 font-sans text-2xl font-medium tabular-nums">{value}</dd>
      {note && <p className="mt-1 text-xs text-muted">{note}</p>}
    </div>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const actor = await requirePermission("report:read", "/admin/reports");
  const filters = parseReportFilters(sp);
  const [report, options] = await Promise.all([getReport(actor, filters), reportFilterOptions(actor)]);
  const query = new URLSearchParams(Object.entries(filters).map(([k, v]) => [k, String(v)])).toString();
  const filtered = Object.keys(filters).length > 0;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Reports" }]}
        title="Reports"
        description="Live figures from the database. Nothing here is estimated."
        actions={
          <a href={`/api/admin/reports/export${query ? `?${query}` : ""}`} className={buttonClass({ variant: "outline" })}>Export CSV</a>
        }
      />

      <form method="get" className="mb-4 grid gap-3 border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Report filters">
        <Field name="from" type="date" label="From (IST)" defaultValue={filters.from ?? ""} />
        <Field name="to" type="date" label="To (IST)" defaultValue={filters.to ?? ""} />
        <SelectField name="source" label="Lead source" defaultValue={filters.source ?? ""}>
          <option value="">All sources</option>
          {REPORT_SOURCES.map((s) => <option key={s} value={s}>{SOURCE_LABEL(s)}</option>)}
        </SelectField>
        <SelectField name="projectId" label="Project" defaultValue={filters.projectId ?? ""}>
          <option value="">All projects</option>
          {options.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </SelectField>
        <SelectField name="builderId" label="Builder" defaultValue={filters.builderId ?? ""}>
          <option value="">All builders</option>
          {options.builders.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </SelectField>
        <SelectField name="partnerId" label="Partner" defaultValue={filters.partnerId ?? ""}>
          <option value="">All partners</option>
          {options.partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </SelectField>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-3">
          <Button type="submit">Apply filters</Button>
          {filtered && <Link href="/admin/reports" className={buttonClass({ variant: "ghost" })}>Clear</Link>}
        </div>
      </form>

      <p className="mb-6 text-sm text-muted" aria-live="polite">Last refreshed {formatDateTimeIST(report.lastRefreshed)} IST. Reload the page to refresh.</p>

      <div className="space-y-6">
        <Panel title="Lead funnel">
          <p className="mb-3 text-sm text-muted">Leads created in the range, by current stage.</p>
          {report.funnel.total === 0 ? (
            <p className="text-sm text-muted">No leads match these filters.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Lead funnel by current stage</caption>
              <thead><tr className="text-xs uppercase tracking-wider text-muted"><th scope="col" className="py-2 pr-3 font-medium">Stage</th><th scope="col" className="py-2 pr-3 font-medium">Leads</th><th scope="col" className="w-1/2 py-2 font-medium">Share</th></tr></thead>
              <tbody>
                {report.funnel.stages.map((s) => (
                  <tr key={s.stage} className="border-t border-border">
                    <th scope="row" className="py-2 pr-3 font-normal">{LEAD_STATUS_LABEL[s.stage as LeadStatusValue]}</th>
                    <td className="py-2 pr-3 tabular-nums">{s.count}</td>
                    <td className="py-2"><div className="flex items-center gap-2"><div className="h-2 bg-surface-2" style={{ width: "100%" }}><div className="h-2 bg-burgundy" style={{ width: `${s.pctOfTotal ?? 0}%` }} /></div><span className="w-14 text-right tabular-nums">{pct(s.pctOfTotal)}</span></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-3 text-sm">Total leads: <span className="font-medium tabular-nums">{report.funnel.total}</span></p>
        </Panel>

        <Panel title="Assignment SLA">
          {report.sla.total === 0 ? <p className="text-sm text-muted">No leads with a response deadline in this range.</p> : (
            <dl className="grid gap-3 sm:grid-cols-4">
              <Stat label="Met" value={report.sla.met} />
              <Stat label="Breached" value={report.sla.breached} />
              <Stat label="Pending" value={report.sla.pending} />
              <Stat label="Met rate" value={pct(report.sla.metRate)} note="Of decided leads" />
            </dl>
          )}
        </Panel>

        <Panel title="Site visits">
          <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {Object.entries(report.visits.counts).map(([k, v]) => <Stat key={k} label={VISIT_LABEL[k] ?? k} value={v} />)}
            <Stat label="Completion rate" value={pct(report.visits.completionRate)} note="Completed ÷ (completed + no-show)" />
          </dl>
        </Panel>

        <Panel title="Bookings and value">
          <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {Object.entries(report.bookings.counts).map(([k, v]) => <Stat key={k} label={BOOKING_LABEL[k] ?? k} value={v.count} />)}
            <Stat label="Confirmation rate" value={pct(report.bookings.confirmationRate)} note="Confirmed ÷ decided" />
          </dl>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            <Stat label="Gross pipeline value (held, unconfirmed)" value={exactInr(report.bookings.grossPipelinePaise)} note="Not included in confirmed value" />
            <Stat label="Confirmed booking value" value={exactInr(report.bookings.confirmedValuePaise)} note="Builder-confirmed bookings only" />
          </dl>
        </Panel>

        {report.commission ? (
          <Panel title="Commission">
            {report.commission.truncated && <div className="mb-3"><Notice tone="warning">Showing the first 10,000 claims in this range. Narrow the filters for exact totals.</Notice></div>}
            <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {Object.entries(report.commission.byStatus).map(([k, v]) => <Stat key={k} label={`${CLAIM_LABEL[k] ?? k} (${v.count})`} value={exactInr(v.netPaise)} />)}
            </dl>
            <dl className="mt-4 grid gap-3 sm:grid-cols-2">
              <Stat label="Payable commission" value={exactInr(report.commission.payablePaise)} note="Approved and invoiced, net of recorded payouts" />
              <Stat label="Paid (reconciled)" value={exactInr(report.commission.paidPaise)} note="Payments recorded outside the platform" />
            </dl>
          </Panel>
        ) : (
          <Notice tone="info">Commission figures are visible to finance roles only.</Notice>
        )}

        <Panel title="Definitions">
          <dl className="grid gap-4 md:grid-cols-2">
            {report.definitions.map((d) => (
              <div key={d.term}>
                <dt className="font-medium">{d.term}</dt>
                <dd className="text-sm text-muted">{d.meaning}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>
    </>
  );
}
