import { route, json } from "@/server/security/api";
import { apiActor } from "@/app/api/admin/_lib/guard";
import { listLeadsAdmin, parseLeadFilters } from "@/server/services/crm-admin";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  const filters = parseLeadFilters(Object.fromEntries(new URL(req.url).searchParams));
  return json(await listLeadsAdmin(actor, filters));
});
