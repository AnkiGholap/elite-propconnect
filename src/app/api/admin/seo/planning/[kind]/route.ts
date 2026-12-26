import { z } from "zod";
import { route, json, HttpError } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../_lib/guard";
import { createPlanItem, listPlan } from "@/server/services/seo";
import { isPlanKind } from "@/features/seo/planning";

export const dynamic = "force-dynamic";

async function kindOf(params: Promise<Record<string, string>>) {
  const { kind } = await params;
  if (!kind || !isPlanKind(kind)) throw new HttpError(404, "not_found", "Unknown plan type");
  return kind;
}

export const GET = route(async (req, { params }) => {
  const actor = await apiActor(req);
  return json(await listPlan(actor, await kindOf(params)));
});

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const item = await createPlanItem(actor, await kindOf(params), await readJson(req, z.unknown(), 20_000), ctxOf(req, requestId));
  return json(item, { status: 201 });
});
