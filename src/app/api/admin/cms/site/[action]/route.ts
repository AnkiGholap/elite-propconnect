import { z } from "zod";
import { route, json, notFound } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../_lib/guard";
import { discardSiteDraft, publishSite, rollbackSite } from "@/server/services/cms";

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const ctx = ctxOf(req, requestId);
  switch ((await params).action) {
    case "publish":
      return json(await publishSite(actor, ctx));
    case "discard":
      return json(await discardSiteDraft(actor, ctx));
    case "rollback": {
      const { revision } = await readJson(req, z.object({ revision: z.number().int().positive() }));
      return json(await rollbackSite(actor, revision, ctx));
    }
    default:
      throw notFound("Action");
  }
});
