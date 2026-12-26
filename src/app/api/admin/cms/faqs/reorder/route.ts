import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../_lib/guard";
import { reorderFaqs } from "@/server/services/cms";

export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  const { ids } = await readJson(req, z.object({ ids: z.array(z.string().min(1).max(40)).max(500) }));
  return json(await reorderFaqs(actor, ids, ctxOf(req, requestId)));
});
