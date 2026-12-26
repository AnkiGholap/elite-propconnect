import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/session";
import { HttpError } from "@/server/security/api";
import { getCampaign } from "@/server/services/marketing-campaigns";
import { listProviders } from "@/server/services/marketing-connections";
import { PageHeader, Panel, TableShell, Td, Th } from "@/components/admin/page";
import { Notice } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { CampaignActions } from "@/components/marketing/campaign-actions";
import { IntegrationBadge, Meter, StatusPill } from "@/components/marketing/ui";
import { rupees } from "@/components/marketing/format";
import { formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Campaign" };

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("marketing:read", `/admin/marketing/campaigns/${id}`);
  const c = await getCampaign(actor, id).catch((e) => {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  });
  if (!c) notFound();
  const providers = await listProviders(actor);
  const provider = providers.find((p) => p.provider === (c.platform === "META" ? "meta" : "google_ads"))!;
  const search = c.platform === "GOOGLE";
  const host = (() => {
    try {
      return new URL(c.landingUrl).host;
    } catch {
      return "";
    }
  })();

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Marketing", href: "/admin/marketing" }, { label: "Campaigns", href: "/admin/marketing/campaigns" }, { label: c.name }]}
        title={c.name}
        description={`${c.platform === "META" ? "Meta" : "Google Ads"} · ${c.projectName ?? "Project not published"}`}
        actions={c.actions.canEdit ? <Link href={`/admin/marketing/campaigns/${c.id}/edit`} className={buttonClass({ variant: "outline" })}>Edit</Link> : undefined}
      />

      <div className="mb-6 flex flex-wrap items-center gap-3 text-sm">
        <StatusPill status={c.status} />
        <span className="flex items-center gap-2 text-muted">Provider <IntegrationBadge status={provider.status} /></span>
        {c.remoteId ? <span className="text-muted">Provider campaign {c.remoteId}</span> : <span className="text-muted">Not created on the provider yet</span>}
      </div>

      <div className="mb-6 space-y-3">
        {c.projectStale && <Notice tone="danger">The project was republished or unpublished after this campaign was drafted. It cannot be created or activated until it is rebuilt from the current version.</Notice>}
        {provider.status !== "CONNECTED" && <Notice tone="warning">Provider is {provider.status.toLowerCase().replaceAll("_", " ")}. {provider.reason}</Notice>}
      </div>

      <div className="mb-8"><CampaignActions campaign={JSON.parse(JSON.stringify(c))} provider={{ status: provider.status, reason: provider.reason }} /></div>

      <dl className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Meter label="Daily budget" value={rupees(c.dailyBudgetPaise)} />
        <Meter label="Spend cap" value={rupees(c.spendCapPaise)} />
        <Meter label="Reported spend" value={c.metrics.length ? rupees(c.spentPaise) : "Not synced"} />
        <Meter label="Schedule (IST)" value={`${c.startsAt ? formatDateTimeIST(c.startsAt) : "On activation"}${c.endsAt ? ` to ${formatDateTimeIST(c.endsAt)}` : ""}`} />
      </dl>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Targeting">
          <ul className="space-y-1 text-sm">
            {c.targeting.locations.map((l, i) => <li key={i}>{l.city}, {l.state}{l.radiusKm ? ` · ${l.radiusKm} km radius` : ""}</li>)}
          </ul>
          {c.targeting.keywords.length > 0 && <p className="mt-3 text-sm"><span className="text-muted">Keywords:</span> {c.targeting.keywords.join(", ")}</p>}
          {c.platform === "META" && <p className="mt-3 text-xs text-muted">Housing category: no age, gender, postcode or interest targeting.</p>}
          <p className="mt-3 break-all text-xs text-muted">Destination: {c.landingUrl}</p>
        </Panel>
        <Panel title="Ad previews">
          <ul className="space-y-3">
            {c.previews.map((a, i) => (
              <li key={i} className="border border-border p-3 text-sm">
                {search ? (
                  <>
                    <p className="text-xs"><span className="border border-text px-1 font-medium">Ad</span> <span className="text-muted">{host}</span></p>
                    <p className="text-lg text-info">{a.headline}</p>
                    <p>{a.body}</p>
                  </>
                ) : (
                  <>
                    <p className="text-xs text-muted">Sponsored · Housing ad</p>
                    <p>{a.body}</p>
                    <p className="mt-2 border border-border bg-surface-2 p-2 font-medium">{a.headline}</p>
                  </>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel title="Daily results" className="mt-6">
        <p className="mb-3 text-sm text-muted">Reported by the provider. Filled only by the metrics sync; nothing here is typed in or estimated.</p>
        {c.metrics.length === 0 ? (
          <p className="text-sm text-muted">No metrics have been synced yet.{c.remoteId ? "" : " The campaign has not been created on the provider."}</p>
        ) : (
          <TableShell caption="Daily provider-reported metrics">
            <thead>
              <tr><Th>Date</Th><Th className="text-right">Impressions</Th><Th className="text-right">Reach</Th><Th className="text-right">Clicks</Th><Th className="text-right">Spend</Th><Th className="text-right">Conversions</Th></tr>
            </thead>
            <tbody>
              {c.metrics.map((m) => (
                <tr key={m.date}>
                  <Td className="tabular-nums">{m.date}</Td>
                  <Td className="text-right tabular-nums">{m.impressions.toLocaleString("en-IN")}</Td>
                  <Td className="text-right tabular-nums">{m.reach ? m.reach.toLocaleString("en-IN") : "n/a"}</Td>
                  <Td className="text-right tabular-nums">{m.clicks.toLocaleString("en-IN")}</Td>
                  <Td className="text-right tabular-nums">{rupees(m.spendPaise)}</Td>
                  <Td className="text-right tabular-nums">{m.conversions}</Td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </Panel>

      <Panel title="Change log" className="mt-6">
        <ol className="space-y-2 text-sm">
          {c.changes.map((x) => (
            <li key={x.id} className="flex flex-wrap gap-x-3">
              <span className="w-44 shrink-0 tabular-nums text-muted">{formatDateTimeIST(x.at)} IST</span>
              <span>{x.summary}</span>
              <span className="text-muted">{x.actorId === "system" ? "system" : `by ${x.actorId}`}</span>
            </li>
          ))}
        </ol>
      </Panel>
    </>
  );
}
