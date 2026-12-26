import { route, json } from "@/server/security/api";
import { apiActor, pageParam } from "@/app/api/admin/_lib/guard";
import { listTicketsStaff } from "@/server/services/crm-admin";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  const url = new URL(req.url);
  return json(await listTicketsStaff(actor, { status: url.searchParams.get("status") ?? undefined, q: url.searchParams.get("q") ?? undefined, page: pageParam(url) }));
});
