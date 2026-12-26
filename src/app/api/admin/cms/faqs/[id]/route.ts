import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../_lib/guard";
import { deleteFaq, updateFaq } from "@/server/services/cms";

export const PATCH = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  return json(await updateFaq(actor, (await params).id!, await readJson(req, z.unknown()), ctxOf(req, requestId)));
});

export const DELETE = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  return json(await deleteFaq(actor, (await params).id!, ctxOf(req, requestId)));
});
