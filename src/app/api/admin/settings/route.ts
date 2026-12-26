import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "@/app/api/admin/_lib/guard";
import { getSettings, updateSettings } from "@/server/services/settings";

export const GET = route(async (req) => json(await getSettings(await apiActor(req))));

export const PATCH = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  return json(await updateSettings(actor, await readJson(req, z.unknown(), 5_000), ctxOf(req, requestId)));
});
