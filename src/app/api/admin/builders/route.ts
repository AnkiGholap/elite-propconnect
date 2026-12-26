import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, pageParam, readJson } from "../_lib/guard";
import { createBuilder, listBuilders } from "@/server/services/builders";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  const url = new URL(req.url);
  const active = url.searchParams.get("active");
  const data = await listBuilders(actor, {
    q: url.searchParams.get("q") ?? undefined,
    active: active === "true" ? true : active === "false" ? false : undefined,
    page: pageParam(url),
  });
  return json(data);
});

export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  const body = await readJson(req, z.unknown());
  const created = await createBuilder(actor, body, ctxOf(req, requestId));
  return json(created, { status: 201 });
});
