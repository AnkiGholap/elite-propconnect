import { route, json } from "@/server/security/api";
import { readJson, reqCtx, sessionActor } from "@/features/partners/http";
import { getOwnPartner, updateOwnPartner } from "@/server/services/partners";

export const GET = route(async () => json(await getOwnPartner(await sessionActor())));

export const PATCH = route(async (req, { requestId }) => {
  const actor = await sessionActor();
  return json(await updateOwnPartner(actor, await readJson(req), reqCtx(req, requestId)));
});
