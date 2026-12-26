import { json, route } from "@/server/security/api";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import { listPublicBuilders } from "@/server/services/public-projects";

export const dynamic = "force-dynamic";

export const GET = route(async (req) => {
  await rateLimit(`pub:builders:ip:${clientIp(req.headers)}`, 120, 60);
  return json({ items: await listPublicBuilders() }, { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=120" } });
});
