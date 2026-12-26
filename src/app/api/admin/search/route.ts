import { route, json } from "@/server/security/api";
import { apiActor } from "@/app/api/admin/_lib/guard";
import { rateLimit } from "@/server/security/rate-limit";
import { globalSearch } from "@/server/services/search";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  await rateLimit(`admin-search:${actor.userId}`, 120, 60);
  return json(await globalSearch(actor, new URL(req.url).searchParams.get("q") ?? ""), { headers: { "cache-control": "private, no-store" } });
});
