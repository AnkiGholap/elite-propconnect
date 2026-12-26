import { z } from "zod";
import { route, json, notFound } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../_lib/guard";
import { KIND_ROUTE } from "@/features/cms/schema";
import { getEntity, saveEntity } from "@/server/services/cms";

export const GET = route(async (req, { params }) => {
  const actor = await apiActor(req);
  const p = await params;
  const kind = KIND_ROUTE[p.kind!];
  if (!kind) throw notFound("Content type");
  return json(await getEntity(actor, kind, p.id!));
});

export const PATCH = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const p = await params;
  const kind = KIND_ROUTE[p.kind!];
  if (!kind) throw notFound("Content type");
  return json(await saveEntity(actor, kind, p.id!, await readJson(req, z.unknown()), ctxOf(req, requestId)));
});
