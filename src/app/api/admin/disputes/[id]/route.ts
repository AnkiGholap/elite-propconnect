import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "@/app/api/admin/_lib/guard";
import { resolveDispute } from "@/server/services/leads";

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  return json(await resolveDispute(actor, (await params).id!, await readJson(req, z.unknown(), 10_000), ctxOf(req, requestId)));
});
