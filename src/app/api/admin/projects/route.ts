import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, pageParam, readJson } from "../_lib/guard";
import { createProject, listProjects } from "@/server/services/projects";
import { STAGES } from "@/features/projects/workflow";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  const url = new URL(req.url);
  const status = z.enum(STAGES).safeParse(url.searchParams.get("status"));
  return json(
    await listProjects(actor, {
      q: url.searchParams.get("q") ?? undefined,
      status: status.success ? status.data : undefined,
      builderId: url.searchParams.get("builderId") ?? undefined,
      page: pageParam(url),
    }),
  );
});

export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  const body = await readJson(req, z.object({ builderId: z.string().min(1), name: z.string() }));
  return json(await createProject(actor, body, ctxOf(req, requestId)), { status: 201 });
});
