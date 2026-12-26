import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "@/app/api/admin/_lib/guard";
import { submitProjectUpdate } from "@/server/services/builder-portal";

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const body = await readJson(req, z.unknown(), 60000);
  return json(await submitProjectUpdate(actor, (await params).id!, body, ctxOf(req, requestId)), { status: 201 });
});
