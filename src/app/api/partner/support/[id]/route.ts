import { route, json } from "@/server/security/api";
import { readJson, sessionActor } from "@/features/partners/http";
import { getTicket, replyToTicket } from "@/features/partners/workspace";

export const GET = route(async (_req, { params }) => json(await getTicket(await sessionActor(), (await params).id!)));

export const POST = route(async (req, { params }) => {
  const actor = await sessionActor();
  await replyToTicket(actor, (await params).id!, await readJson(req));
  return json({ ok: true }, { status: 201 });
});
