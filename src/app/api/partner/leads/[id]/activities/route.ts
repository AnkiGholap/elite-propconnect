import { route, json } from "@/server/security/api";
import { readJson, reqCtx, sessionActor } from "@/features/partners/http";
import { addPartnerActivity, getPartnerLead } from "@/server/services/leads";

export const GET = route(async (_req, { params }) => json({ items: (await getPartnerLead(await sessionActor(), (await params).id!)).activities }));

export const POST = route(async (req, { requestId, params }) => {
  const actor = await sessionActor();
  return json(await addPartnerActivity(actor, (await params).id!, await readJson(req), reqCtx(req, requestId)), { status: 201 });
});
