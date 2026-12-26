import { z } from "zod";
import { route, json } from "@/server/security/api";
import { queryOf, readJson, sessionActor } from "@/features/partners/http";
import { listNotifications, markAllRead, markRead, unreadCount } from "@/server/services/notifications";

export const GET = route(async (req) => {
  const actor = await sessionActor();
  const { unread, cursor, limit } = queryOf(req);
  const page = await listNotifications(actor, { unreadOnly: unread === "1", cursor, limit: limit ? Number(limit) : undefined });
  return json({ ...page, unread: await unreadCount(actor) });
});

const bodySchema = z.union([z.object({ all: z.literal(true) }), z.object({ ids: z.array(z.string().min(1)).min(1).max(100) })]);

export const POST = route(async (req) => {
  const actor = await sessionActor();
  const body = bodySchema.parse(await readJson(req));
  const updated = "all" in body ? await markAllRead(actor) : await markRead(actor, body.ids);
  return json({ updated });
});
