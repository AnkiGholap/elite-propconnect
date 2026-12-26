import { route } from "@/server/security/api";
import { assertSameOrigin, reqCtx, sessionActor } from "@/features/partners/http";
import { revokeReferralLink } from "@/features/partners/workspace";

export const DELETE = route(async (req, { requestId, params }) => {
  assertSameOrigin(req);
  await revokeReferralLink(await sessionActor(), (await params).id!, reqCtx(req, requestId));
  return new Response(null, { status: 204 });
});
