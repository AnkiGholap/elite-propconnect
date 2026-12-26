import { route, json } from "@/server/security/api";
import { readJson, reqCtx, sessionActor } from "@/features/partners/http";
import { updatePartnerLeadStatus } from "@/server/services/leads";

export const PATCH = route(async (req, { requestId, params }) => {
  const actor = await sessionActor();
  return json(await updatePartnerLeadStatus(actor, (await params).id!, await readJson(req), reqCtx(req, requestId)));
});
