import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../_lib/guard";
import { actOnRule } from "@/server/services/commissions";

export const PATCH = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  return json(await actOnRule(actor, (await params).id!, await readJson(req, z.unknown()), ctxOf(req, requestId)));
});
