import { route, json } from "@/server/security/api";
import { readJson, reqCtx, sessionActor } from "@/features/partners/http";
import { actOnPartnerVisit, getPartnerVisit } from "@/server/services/visits";

export const GET = route(async (_req, { params }) => json(await getPartnerVisit(await sessionActor(), (await params).id!)));

export const PATCH = route(async (req, { params, requestId }) => {
  const actor = await sessionActor();
  return json(await actOnPartnerVisit(actor, (await params).id!, await readJson(req), reqCtx(req, requestId)));
});
