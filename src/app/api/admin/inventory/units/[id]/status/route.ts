import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../../_lib/guard";
import { changeUnitStatus } from "@/server/services/inventory";

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id } = await params;
  return json(await changeUnitStatus(actor, id!, await readJson(req, z.unknown()), ctxOf(req, requestId)));
});
