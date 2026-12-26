import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../_lib/guard";
import { getBuilder, updateBuilder } from "@/server/services/builders";

export const GET = route(async (req, { params }) => {
  const actor = await apiActor(req);
  const { id } = await params;
  return json(await getBuilder(actor, id!));
});

export const PATCH = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id } = await params;
  await updateBuilder(actor, id!, await readJson(req, z.unknown()), ctxOf(req, requestId));
  return json({ ok: true });
});
