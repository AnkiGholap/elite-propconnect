import { json, route } from "@/server/security/api";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import { getFacets } from "@/server/services/public-projects";

export const dynamic = "force-dynamic";

export const GET = route(async (req) => {
  await rateLimit(`pub:localities:ip:${clientIp(req.headers)}`, 120, 60);
  const { cities, localities } = await getFacets();
  return json({ cities, items: localities }, { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=120" } });
});
