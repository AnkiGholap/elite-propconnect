import { route, json } from "@/server/security/api";
import { readJson, reqCtx, sessionActor } from "@/features/partners/http";
import { raiseDuplicateDispute } from "@/server/services/leads";

export const POST = route(async (req, { requestId }) => json(await raiseDuplicateDispute(await sessionActor(), await readJson(req), reqCtx(req, requestId)), { status: 202 }));
