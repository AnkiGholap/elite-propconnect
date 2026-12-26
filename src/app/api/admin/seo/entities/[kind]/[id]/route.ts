import { z } from "zod";
import { route, json, HttpError } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../../_lib/guard";
import { updateEntitySeo } from "@/server/services/seo";

export const dynamic = "force-dynamic";

const kinds = z.enum(["post", "page", "locality"]);

export const PATCH = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { kind, id } = await params;
  const k = kinds.safeParse(kind);
  if (!k.success) throw new HttpError(404, "not_found", "Unknown entity type");
  return json(await updateEntitySeo(actor, k.data, id!, await readJson(req, z.unknown(), 50_000), ctxOf(req, requestId)));
});
