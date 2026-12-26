import { route, json } from "@/server/security/api";
import { apiActor, pageParam } from "../_lib/guard";
import { listClaimsStaff } from "@/server/services/commissions";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  const url = new URL(req.url);
  return json(await listClaimsStaff(actor, { status: url.searchParams.get("status") ?? undefined, partnerId: url.searchParams.get("partnerId") ?? undefined, page: pageParam(url) }));
});
