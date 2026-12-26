import { z } from "zod";
import { route, json } from "@/server/security/api";
import { assertSameOrigin, readJson, sessionActor } from "@/features/partners/http";
import { deleteTask, setTaskDone } from "@/features/partners/workspace";

export const PATCH = route(async (req, { params }) => {
  const actor = await sessionActor();
  const { done } = z.object({ done: z.boolean() }).parse(await readJson(req));
  await setTaskDone(actor, (await params).id!, done);
  return json({ ok: true });
});

export const DELETE = route(async (req, { params }) => {
  assertSameOrigin(req);
  await deleteTask(await sessionActor(), (await params).id!);
  return new Response(null, { status: 204 });
});
