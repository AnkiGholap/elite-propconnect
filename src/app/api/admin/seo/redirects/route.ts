import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../_lib/guard";
import { createRedirect, listRedirects } from "@/server/services/seo";

export const dynamic = "force-dynamic";

export const GET = route(async (req) => json(await listRedirects(await apiActor(req))));

export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  const rule = await createRedirect(actor, await readJson(req, z.unknown(), 20_000), ctxOf(req, requestId));
  return json(rule, { status: 201 });
});
