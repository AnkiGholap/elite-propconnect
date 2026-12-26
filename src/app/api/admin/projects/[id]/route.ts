import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../_lib/guard";
import { getProject, saveDraft } from "@/server/services/projects";

export const GET = route(async (req, { params }) => {
  const actor = await apiActor(req);
  const { id } = await params;
  return json(await getProject(actor, id!));
});

export const PATCH = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id } = await params;
  const body = await readJson(req, z.object({ draft: z.unknown(), expectedUpdatedAt: z.string() }), 600_000);
  return json(await saveDraft(actor, id!, body, ctxOf(req, requestId)));
});
