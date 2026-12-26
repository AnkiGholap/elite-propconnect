import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../_lib/guard";
import { createTower } from "@/server/services/inventory";

export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  return json(await createTower(actor, await readJson(req, z.unknown()), ctxOf(req, requestId)), { status: 201 });
});
