import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../_lib/guard";
import { createRule, listRules } from "@/server/services/commissions";

export const GET = route(async (req) => json(await listRules(await apiActor(req))));

export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  return json(await createRule(actor, await readJson(req, z.unknown()), ctxOf(req, requestId)), { status: 201 });
});
