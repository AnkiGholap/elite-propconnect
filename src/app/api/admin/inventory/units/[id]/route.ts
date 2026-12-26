import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../_lib/guard";
import { updateUnit } from "@/server/services/inventory";

export const PATCH = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id } = await params;
  return json(await updateUnit(actor, id!, await readJson(req, z.unknown()), ctxOf(req, requestId)));
});
