import { z } from "zod";
import { route, json, notFound } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../../_lib/guard";
import { KIND_ROUTE } from "@/features/cms/schema";
import { discardPending, publishEntity, returnToDraft, rollbackEntity, submitForReview, unpublishEntity } from "@/server/services/cms";

const body = z.object({ revision: z.number().int().positive().optional(), note: z.string().trim().max(500).optional() }).default({});

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const p = await params;
  const kind = KIND_ROUTE[p.kind!];
  if (!kind) throw notFound("Content type");
  const ctx = ctxOf(req, requestId);
  const id = p.id!;
  const input = req.headers.get("content-length") === "0" ? {} : await readJson(req, body);
  switch (p.action) {
    case "submit":
      return json(await submitForReview(actor, kind, id, ctx));
    case "publish":
      return json(await publishEntity(actor, kind, id, ctx));
    case "return":
      return json(await returnToDraft(actor, kind, id, input.note, ctx));
    case "unpublish":
      return json(await unpublishEntity(actor, kind, id, false, ctx));
    case "archive":
      return json(await unpublishEntity(actor, kind, id, true, ctx));
    case "discard":
      return json(await discardPending(actor, kind, id, ctx));
    case "rollback": {
      if (!input.revision) throw notFound("Revision");
      return json(await rollbackEntity(actor, kind, id, input.revision, ctx));
    }
    default:
      throw notFound("Action");
  }
});
