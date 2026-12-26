import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "@/app/api/admin/_lib/guard";
import { getBuilderRequestAdmin, reviewBuilderRequest } from "@/server/services/builder-portal";

export const GET = route(async (req, { params }) => json(await getBuilderRequestAdmin(await apiActor(req), (await params).id!)));

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const body = await readJson(req, z.unknown(), 10000);
  return json(await reviewBuilderRequest(actor, (await params).id!, body, ctxOf(req, requestId)));
});
