import { route, json } from "@/server/security/api";
import { queryOf, readJson, sessionActor } from "@/features/partners/http";
import { createTask, listTasks } from "@/features/partners/workspace";

export const GET = route(async (req) => json({ items: await listTasks(await sessionActor(), { filter: queryOf(req).filter === "done" ? "done" : "open" }) }));

export const POST = route(async (req) => {
  const actor = await sessionActor();
  return json(await createTask(actor, await readJson(req)), { status: 201 });
});
