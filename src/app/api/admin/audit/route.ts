import { route, json } from "@/server/security/api";
import { apiActor } from "@/app/api/admin/_lib/guard";
import { listAudit, parseAuditFilters } from "@/server/services/audit-query";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  return json(await listAudit(actor, parseAuditFilters(Object.fromEntries(new URL(req.url).searchParams))), { headers: { "cache-control": "private, no-store" } });
});
