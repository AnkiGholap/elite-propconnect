import { route, json } from "@/server/security/api";
import { assertSameOrigin, reqCtx, sessionActor } from "@/features/partners/http";
import { getPartnerClaim, submitPartnerClaim } from "@/server/services/commissions";

export const GET = route(async (_req, { params }) => json(await getPartnerClaim(await sessionActor(), (await params).id!)));

export const PATCH = route(async (req, { params, requestId }) => {
  assertSameOrigin(req);
  const actor = await sessionActor();
  return json(await submitPartnerClaim(actor, (await params).id!, reqCtx(req, requestId)));
});
