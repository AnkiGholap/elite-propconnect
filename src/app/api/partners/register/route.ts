import { route, json } from "@/server/security/api";
import { readJson, reqCtx, sessionActor } from "@/features/partners/http";
import { registerPartner } from "@/server/services/partners";

export const POST = route(async (req, { requestId }) => {
  const actor = await sessionActor();
  const created = await registerPartner(actor, await readJson(req), reqCtx(req, requestId));
  return json(created, { status: 201 });
});
