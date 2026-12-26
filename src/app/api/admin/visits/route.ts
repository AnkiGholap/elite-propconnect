import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, pageParam, readJson } from "../_lib/guard";
import { listVisitsStaff, requestVisitStaff } from "@/server/services/visits";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  const url = new URL(req.url);
  return json(await listVisitsStaff(actor, { status: url.searchParams.get("status") ?? undefined, page: pageParam(url) }));
});

export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  return json(await requestVisitStaff(actor, await readJson(req, z.unknown()), ctxOf(req, requestId)), { status: 201 });
});
