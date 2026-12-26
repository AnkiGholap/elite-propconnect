import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, readJson } from "@/app/api/admin/_lib/guard";
import { listNotifications, markAllRead, markRead, unreadCount } from "@/server/services/notifications";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  const sp = new URL(req.url).searchParams;
  const page = await listNotifications(actor, { unreadOnly: sp.get("unread") === "1", cursor: sp.get("cursor") ?? undefined });
  return json({ ...page, unread: await unreadCount(actor) });
});

const bodySchema = z.union([z.object({ all: z.literal(true) }), z.object({ ids: z.array(z.string().min(1)).min(1).max(100) })]);

export const POST = route(async (req) => {
  const actor = await apiActor(req);
  const body = await readJson(req, bodySchema, 20_000);
  return json({ updated: "all" in body ? await markAllRead(actor) : await markRead(actor, body.ids) });
});
