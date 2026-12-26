import { route, json } from "@/server/security/api";
import { queryOf, readJson, reqCtx, sessionActor } from "@/features/partners/http";
import { listPartnerVisits, requestPartnerVisit } from "@/server/services/visits";

export const GET = route(async (req) => json(await listPartnerVisits(await sessionActor(), { status: queryOf(req).status })));

export const POST = route(async (req, { requestId }) => {
  const actor = await sessionActor();
  return json(await requestPartnerVisit(actor, await readJson(req), reqCtx(req, requestId)), { status: 201 });
});
