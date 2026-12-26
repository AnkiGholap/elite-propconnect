import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, pageParam, readJson } from "../_lib/guard";
import { listPayouts, recordPayout } from "@/server/services/commissions";

export const GET = route(async (req) => json(await listPayouts(await apiActor(req), { page: pageParam(new URL(req.url)) })));

export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  return json(await recordPayout(actor, await readJson(req, z.unknown()), ctxOf(req, requestId)), { status: 201 });
});
