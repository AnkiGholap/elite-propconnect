import { route, json } from "@/server/security/api";
import { apiActor, pageParam } from "@/app/api/admin/_lib/guard";
import { listBuilderUnits } from "@/server/services/builder-portal";

export const GET = route(async (req, { params }) => {
  const actor = await apiActor(req);
  const url = new URL(req.url);
  return json(await listBuilderUnits(actor, (await params).id!, { status: url.searchParams.get("status") ?? undefined, q: url.searchParams.get("q") ?? undefined, page: pageParam(url) }));
});
