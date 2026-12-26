import type { Metadata } from "next";
import { requirePermission } from "@/server/auth/session";
import { marketingReport } from "@/server/services/marketing-campaigns";
import { PageHeader, Panel, TableShell, Td, Th } from "@/components/admin/page";
import { EmptyState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { StatusPill } from "@/components/marketing/ui";
import { rupees } from "@/components/marketing/format";
import { dayRangeUtc, lastDaysIst } from "@/features/marketing/calendar";
import { formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Marketing reports" };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const input = "block min-h-11 rounded-[var(--radius)] border border-border-strong bg-surface px-3 text-[15px] font-normal";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const actor = await requirePermission("marketing:read", "/admin/marketing/reports");
  const sp = await searchParams;
  const { from: defaultFrom, to: today } = lastDaysIst(30);
  const to = sp.to && DAY.test(sp.to) ? sp.to : today;
  const from = sp.from && DAY.test(sp.from) ? sp.from : defaultFrom;
  const range = dayRangeUtc(from <= to ? from : to, from <= to ? to : from);
  const report = await marketingReport(actor, range);
  const nothing = report.paid.every((p) => p.providerReported.lastSyncedAt === null && p.crm.leads === 0);

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Marketing", href: "/admin/marketing" }, { label: "Reports" }]}
        title="Reports"
        description="What the ad platforms report, next to what the CRM attributes. The two are never added together."
      />
      <form method="get" role="search" className="mb-6 flex flex-wrap items-end gap-3">
        <label className="space-y-1.5 text-sm font-medium"><span>From (IST)</span><input type="date" name="from" defaultValue={from} max={today} className={input} /></label>
        <label className="space-y-1.5 text-sm font-medium"><span>To (IST)</span><input type="date" name="to" defaultValue={to} max={today} className={input} /></label>
        <button type="submit" className={buttonClass({ variant: "outline" })}>Apply</button>
      </form>

      <ul className="mb-6 list-disc space-y-1 pl-5 text-sm text-muted">{report.notes.map((n) => <li key={n}>{n}</li>)}</ul>

      <Panel title="Paid campaigns">
        {report.paid.length === 0 ? (
          <EmptyState title="No campaigns" body="Paid results appear here once a campaign exists." />
        ) : (
          <>
            {nothing && <p className="mb-3 text-sm text-muted">No provider metrics have been synced and no leads are attributed in this range yet.</p>}
            <TableShell caption="Paid campaigns: provider-reported figures and CRM attribution in separate column groups">
              <thead>
                <tr>
                  <th rowSpan={2} scope="col" className="border-b border-border-strong bg-surface-2 px-4 py-2.5 text-left text-xs font-medium uppercase tracking-wider text-muted">Campaign</th>
                  <th colSpan={5} scope="colgroup" className="border-b border-l border-border-strong bg-surface-2 px-4 py-2 text-center text-xs font-medium uppercase tracking-wider text-text">Reported by the provider</th>
                  <th colSpan={4} scope="colgroup" className="border-b border-l border-border-strong bg-surface-2 px-4 py-2 text-center text-xs font-medium uppercase tracking-wider text-text">Attributed in the CRM</th>
                </tr>
                <tr>
                  <Th className="border-l border-border-strong text-right">Impressions</Th><Th className="text-right">Clicks</Th><Th className="text-right">Spend</Th><Th className="text-right">Conversions</Th><Th>Last synced</Th>
                  <Th className="border-l border-border-strong text-right">Leads</Th><Th className="text-right">Qualified</Th><Th className="text-right">Booked</Th><Th className="text-right">Spend per CRM lead</Th>
                </tr>
              </thead>
              <tbody>
                {report.paid.map((p) => {
                  const synced = p.providerReported.lastSyncedAt !== null;
                  return (
                    <tr key={p.campaignId}>
                      <Td><span className="font-medium">{p.name}</span><div className="mt-1 flex items-center gap-2 text-xs text-muted">{p.platform === "META" ? "Meta" : "Google"} <StatusPill status={p.status} /></div></Td>
                      <Td className="border-l border-border-strong text-right tabular-nums">{synced ? p.providerReported.impressions.toLocaleString("en-IN") : "—"}</Td>
                      <Td className="text-right tabular-nums">{synced ? p.providerReported.clicks.toLocaleString("en-IN") : "—"}</Td>
                      <Td className="text-right tabular-nums">{synced ? rupees(p.providerReported.spendPaise) : "—"}</Td>
                      <Td className="text-right tabular-nums">{synced ? p.providerReported.conversions : "—"}</Td>
                      <Td className="text-xs text-muted">{synced ? `${formatDateTimeIST(p.providerReported.lastSyncedAt!)} IST` : "Not synced"}</Td>
                      <Td className="border-l border-border-strong text-right tabular-nums">{p.crm.leads}</Td>
                      <Td className="text-right tabular-nums">{p.crm.qualified}</Td>
                      <Td className="text-right tabular-nums">{p.crm.booked}</Td>
                      <Td className="text-right tabular-nums">{p.costPerCrmLeadPaise !== null ? rupees(p.costPerCrmLeadPaise) : "—"}</Td>
                    </tr>
                  );
                })}
              </tbody>
            </TableShell>
          </>
        )}
      </Panel>

      <Panel title="Organic posts" className="mt-6">
        <p className="mb-3 text-sm text-muted">Leads that arrived through tagged organic post links. Paid campaigns are excluded. Posts on WhatsApp are manual and counted only when the link was tagged.</p>
        <TableShell caption="Organic social attribution">
          <thead><tr><Th>Source</Th><Th className="text-right">Leads</Th><Th className="text-right">Qualified</Th><Th className="text-right">Booked</Th></tr></thead>
          <tbody>
            {report.organic.map((o) => (
              <tr key={o.source}>
                <Td className="capitalize">{o.source}</Td>
                <Td className="text-right tabular-nums">{o.leads}</Td>
                <Td className="text-right tabular-nums">{o.qualified}</Td>
                <Td className="text-right tabular-nums">{o.booked}</Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      </Panel>
    </>
  );
}
