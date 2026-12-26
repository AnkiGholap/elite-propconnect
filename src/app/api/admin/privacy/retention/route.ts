import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../_lib/guard";
import { getRetentionSettings, setRetentionDays } from "@/server/services/privacy";

export const dynamic = "force-dynamic";

export const GET = route(async (req) => json(await getRetentionSettings(await apiActor(req))));

export const PATCH = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  return json(await setRetentionDays(actor, await readJson(req, z.unknown()), ctxOf(req, requestId)));
});
