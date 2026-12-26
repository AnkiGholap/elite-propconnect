import { route, json } from "@/server/security/api";
import { apiActor } from "@/app/api/admin/_lib/guard";
import { listPartners } from "@/server/services/partners";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  const sp = new URL(req.url).searchParams;
  return json(await listPartners(actor, { status: sp.get("status") ?? undefined, q: sp.get("q") ?? undefined, cursor: sp.get("cursor") ?? undefined }));
});
