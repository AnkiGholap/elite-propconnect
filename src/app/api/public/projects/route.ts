import { json, route } from "@/server/security/api";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import { parseSearchStrict } from "@/features/public/search-params";
import { searchPublicProjects } from "@/server/services/public-projects";

export const dynamic = "force-dynamic";

export const GET = route(async (req) => {
  await rateLimit(`pub:projects:ip:${clientIp(req.headers)}`, 240, 60);
  const search = parseSearchStrict(new URL(req.url).searchParams);
  const { items, nextCursor, total, pins } = await searchPublicProjects(search);
  return json({ items, nextCursor, total, pins }, { headers: { "cache-control": "public, s-maxage=30, stale-while-revalidate=60" } });
});
