import { z } from "zod";
import { route, json, HttpError } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../../_lib/guard";
import { deletePlanItem, updatePlanItem } from "@/server/services/seo";
import { isPlanKind } from "@/features/seo/planning";

export const dynamic = "force-dynamic";

async function kindOf(params: Promise<Record<string, string>>) {
  const p = await params;
  if (!p.kind || !isPlanKind(p.kind)) throw new HttpError(404, "not_found", "Unknown plan type");
  return { kind: p.kind, id: p.id! };
}

export const PATCH = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { kind, id } = await kindOf(params);
  return json(await updatePlanItem(actor, kind, id, await readJson(req, z.unknown(), 20_000), ctxOf(req, requestId)));
});

export const DELETE = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { kind, id } = await kindOf(params);
  await deletePlanItem(actor, kind, id, ctxOf(req, requestId));
  return json({ ok: true });
});
