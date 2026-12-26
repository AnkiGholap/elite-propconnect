import { route, json } from "@/server/security/api";
import { apiActor, pageParam } from "@/app/api/admin/_lib/guard";
import { listBuilderRequestsAdmin } from "@/server/services/builder-portal";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  const url = new URL(req.url);
  const q = (k: string) => url.searchParams.get(k) ?? undefined;
  return json(await listBuilderRequestsAdmin(actor, { status: q("status"), kind: q("kind"), builderId: q("builderId"), page: pageParam(url) }));
});
