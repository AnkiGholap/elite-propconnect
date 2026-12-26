import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../_lib/guard";
import { deleteRedirect, updateRedirect } from "@/server/services/seo";

export const dynamic = "force-dynamic";

export const PATCH = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id } = await params;
  return json(await updateRedirect(actor, id!, await readJson(req, z.unknown(), 20_000), ctxOf(req, requestId)));
});

export const DELETE = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id } = await params;
  await deleteRedirect(actor, id!, ctxOf(req, requestId));
  return json({ ok: true });
});
