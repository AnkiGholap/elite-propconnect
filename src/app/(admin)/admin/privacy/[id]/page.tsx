import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { HttpError } from "@/server/security/api";
import { getPrivacyRequest } from "@/server/services/privacy";
import { PageHeader, Panel, TableShell, Td, Th } from "@/components/admin/page";
import { Badge, EmptyState, Notice } from "@/components/ui/status";
import { RequestActions } from "@/components/privacy/request-actions";
import { REQUEST_TYPE_LABEL } from "@/features/privacy/schema";
import { formatDateTimeIST } from "@/lib/format";

export const metadata: Metadata = { title: "Privacy request" };
export const dynamic = "force-dynamic";

export default async function PrivacyRequestDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("lead:write", `/admin/privacy/${id}`);
  let data;
  try {
    data = await getPrivacyRequest(actor, id);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  }
  const { request: r, leads } = data;
  const stateLabel = r.state === "OPEN" ? "Open" : r.state === "DONE" ? "Completed" : "Rejected";

  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Privacy", href: "/admin/privacy" }, { label: REQUEST_TYPE_LABEL[r.type] }]} title={REQUEST_TYPE_LABEL[r.type]} description={`Received ${formatDateTimeIST(r.createdAt)}`} />
      <div className="space-y-6">
        <Panel title="Request">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-muted">Contact given</dt><dd className="break-all font-medium">{r.contact}</dd></div>
            <div><dt className="text-muted">Status</dt><dd><Badge tone={r.state === "OPEN" ? "warning" : r.state === "DONE" ? "success" : "neutral"}>{stateLabel}</Badge></dd></div>
            <div><dt className="text-muted">Closed</dt><dd>{r.completedAt ? formatDateTimeIST(r.completedAt) : "—"}</dd></div>
          </dl>
          <p className="mt-3 text-sm text-muted">Identity of the requester is not verified by the form. Confirm it with the person through the contact details on file before acting.</p>
        </Panel>

        <Panel title="Matching leads">
          {leads.length === 0 ? (
            <EmptyState title="No matching lead" body="Nothing is stored under this contact. Opt-outs are still recorded as consent evidence." />
          ) : (
            <TableShell caption="Matching leads">
              <thead><tr><Th>Name</Th><Th>Phone</Th><Th>Email</Th><Th>Status</Th></tr></thead>
              <tbody>
                {leads.map((l) => (
                  <tr key={l.id}>
                    <Td>{l.name}</Td><Td>{l.phone ?? "—"}</Td><Td className="break-all">{l.email ?? "—"}</Td>
                    <Td>{l.deletedAt ? <Badge>Anonymised</Badge> : <Badge tone="info">{l.status}</Badge>}</Td>
                  </tr>
                ))}
              </tbody>
            </TableShell>
          )}
        </Panel>

        <Panel title="Handle request">
          {r.state === "OPEN" ? (
            <RequestActions id={r.id} type={r.type} canExport={can(actor, "lead:export")} />
          ) : (
            <Notice tone="info">This request is closed and can no longer be changed.</Notice>
          )}
        </Panel>
      </div>
    </>
  );
}
