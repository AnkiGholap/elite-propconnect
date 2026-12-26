import { route } from "@/server/security/api";
import { assertSameOrigin, reqCtx, sessionActor } from "@/features/partners/http";
import { deleteKycDocument } from "@/server/services/partners";

export const DELETE = route(async (req, { requestId, params }) => {
  assertSameOrigin(req);
  const { id } = await params;
  await deleteKycDocument(await sessionActor(), id!, reqCtx(req, requestId));
  return new Response(null, { status: 204 });
});
