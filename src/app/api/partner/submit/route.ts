import { route, json } from "@/server/security/api";
import { assertSameOrigin, reqCtx, sessionActor } from "@/features/partners/http";
import { submitForReview } from "@/server/services/partners";

export const POST = route(async (req, { requestId }) => {
  assertSameOrigin(req);
  return json(await submitForReview(await sessionActor(), reqCtx(req, requestId)));
});
