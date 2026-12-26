import { route, json } from "@/server/security/api";
import { readJson, sessionActor } from "@/features/partners/http";
import { createTicket, listTickets } from "@/features/partners/workspace";

export const GET = route(async () => json({ items: await listTickets(await sessionActor()) }));

export const POST = route(async (req) => {
  const actor = await sessionActor();
  return json(await createTicket(actor, await readJson(req)), { status: 201 });
});
