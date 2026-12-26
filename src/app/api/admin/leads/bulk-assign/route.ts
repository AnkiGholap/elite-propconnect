import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "@/app/api/admin/_lib/guard";
import { bulkAssignLeads } from "@/server/services/crm-admin";

export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  return json(await bulkAssignLeads(actor, await readJson(req, z.unknown(), 20_000), ctxOf(req, requestId)));
});
