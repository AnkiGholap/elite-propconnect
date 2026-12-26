import type { Metadata } from "next";
import { PageHeader, Panel, TableShell, Td, Th } from "@/components/admin/page";
import { AuditRunner } from "@/components/seo/audit-runner";
import { SeoSubnav } from "@/components/seo/subnav";
import { Badge, EmptyState, Notice } from "@/components/ui/status";
import { ISSUE_LABEL } from "@/features/seo/audit";
import { formatDateTimeIST } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { getLastAudit } from "@/server/services/seo";

export const metadata: Metadata = { title: "Site audit" };
export const dynamic = "force-dynamic";

export default async function AuditPage() {
  const actor = await requirePermission("seo:manage", "/admin/seo/audit");
  const last = await getLastAudit(actor);
  const issues = last ? [...last.issues].sort((a, b) => (a.severity === b.severity ? a.path.localeCompare(b.path) : a.severity === "error" ? -1 : 1)) : [];

  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "SEO", href: "/admin/seo" }, { label: "Site audit" }]} title="Site audit" description="Crawls this site's own published URLs and checks on-page signals." />
      <SeoSubnav current="/admin/seo/audit" />
      <div className="space-y-6">
        <AuditRunner hasPrevious={!!last} />
        {!last ? (
          <EmptyState title="No audit results yet" body="Run the audit to see missing titles, duplicate descriptions, heading problems, missing alt text, canonical mismatches and broken internal links." />
        ) : (
          <>
            <Panel title="Last run">
              <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                <div><dt className="text-muted">Source</dt><dd>{last.source}</dd></div>
                <div><dt className="text-muted">Finished</dt><dd>{formatDateTimeIST(last.finishedAt)}</dd></div>
                <div><dt className="text-muted">Pages / links checked</dt><dd className="tabular-nums">{last.pagesChecked} / {last.linksChecked}</dd></div>
                <div><dt className="text-muted">Errors / warnings</dt><dd className="tabular-nums">{last.summary.errors} / {last.summary.warnings}</dd></div>
              </dl>
              {last.truncated && <p className="mt-3 text-sm text-warning">The site has more URLs than the audit cap; only the first {last.pagesChecked} were checked.</p>}
              <p className="mt-3 text-sm text-muted">{last.disclaimer}</p>
            </Panel>
            {issues.length === 0 ? (
              <Notice tone="success">No issues found in the checked pages.</Notice>
            ) : (
              <TableShell caption="Audit findings">
                <thead><tr><Th>Issue</Th><Th>Page</Th><Th>Detail</Th></tr></thead>
                <tbody>
                  {issues.map((i, n) => (
                    <tr key={`${i.type}-${i.path}-${n}`}>
                      <Td><Badge tone={i.severity === "error" ? "danger" : "warning"}>{ISSUE_LABEL[i.type] ?? i.type}</Badge></Td>
                      <Td className="break-all font-mono text-xs">{i.path}</Td>
                      <Td>{i.detail}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            )}
          </>
        )}
      </div>
    </>
  );
}
