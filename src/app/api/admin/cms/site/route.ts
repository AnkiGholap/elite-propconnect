import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../_lib/guard";
import { getSiteAdmin, previewSite, saveSiteDraft } from "@/server/services/cms";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  const preview = new URL(req.url).searchParams.get("preview");
  if (preview === "draft" || preview === "live") return json(await previewSite(actor, preview));
  return json(await getSiteAdmin(actor));
});

export const PATCH = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  return json(await saveSiteDraft(actor, await readJson(req, z.unknown()), ctxOf(req, requestId)));
});
