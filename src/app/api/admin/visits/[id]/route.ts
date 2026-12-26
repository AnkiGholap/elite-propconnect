import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../_lib/guard";
import { actOnVisitStaff, getVisitStaff } from "@/server/services/visits";

export const GET = route(async (req, { params }) => json(await getVisitStaff(await apiActor(req), (await params).id!)));

export const PATCH = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  return json(await actOnVisitStaff(actor, (await params).id!, await readJson(req, z.unknown()), ctxOf(req, requestId)));
});
