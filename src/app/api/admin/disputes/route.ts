import { route, json } from "@/server/security/api";
import { apiActor } from "@/app/api/admin/_lib/guard";
import { listDisputesAdmin } from "@/server/services/crm-admin";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  return json({ items: await listDisputesAdmin(actor, new URL(req.url).searchParams.get("status") ?? undefined) });
});
