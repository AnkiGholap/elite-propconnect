import { route, json } from "@/server/security/api";
import { readJson, reqCtx, sessionActor } from "@/features/partners/http";
import { acceptAgreementSchema } from "@/features/partners/schema";
import { acceptAgreement } from "@/server/services/partners";

export const POST = route(async (req, { requestId }) => {
  const actor = await sessionActor();
  const input = acceptAgreementSchema.parse(await readJson(req));
  return json(await acceptAgreement(actor, input.version, reqCtx(req, requestId)), { status: 201 });
});
