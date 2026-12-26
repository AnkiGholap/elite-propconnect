import { route, json } from "@/server/security/api";
import { rateLimit } from "@/server/security/rate-limit";
import { apiActor, ctxOf, readJson } from "../../_lib/guard";
import { importUnits } from "@/server/services/inventory";
import { importSchema } from "@/features/inventory/schema";

export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  await rateLimit(`inventory-import:${actor.userId}`, 20, 600);
  const body = await readJson(req, importSchema, 1_200_000);
  return json(await importUnits(actor, body.projectId, body.csv, body.dryRun, ctxOf(req, requestId)));
});
