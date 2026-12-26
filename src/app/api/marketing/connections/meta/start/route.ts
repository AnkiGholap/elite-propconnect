import { route, json } from "@/server/security/api";
import { apiActor, ctxOf } from "../../../../admin/_lib/guard";
import { startMetaOAuth } from "@/server/services/marketing-connections";

export const POST = route(async (req, { requestId }) => json(await startMetaOAuth(await apiActor(req), ctxOf(req, requestId))));
