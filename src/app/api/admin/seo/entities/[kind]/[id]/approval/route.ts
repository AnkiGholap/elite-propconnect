import { z } from "zod";
import { route, json, HttpError } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../../../_lib/guard";
import { setSeoApproval } from "@/server/services/seo";

export const dynamic = "force-dynamic";

const kinds = z.enum(["post", "page", "locality"]);

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { kind, id } = await params;
  const k = kinds.safeParse(kind);
  if (!k.success) throw new HttpError(404, "not_found", "Unknown entity type");
  const { approved } = await readJson(req, z.object({ approved: z.boolean() }), 2_000);
  return json(await setSeoApproval(actor, k.data, id!, approved, ctxOf(req, requestId)));
});
