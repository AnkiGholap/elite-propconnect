import { json, notFound, route } from "@/server/security/api";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import { getPublicProject } from "@/server/services/public-projects";

export const dynamic = "force-dynamic";

export const GET = route(async (req, { params }) => {
  await rateLimit(`pub:project:ip:${clientIp(req.headers)}`, 240, 60);
  const { slug } = await params;
  const lookup = await getPublicProject(slug ?? "");
  if (lookup.kind === "missing") throw notFound("Project");
  if (lookup.kind === "redirect") {
    return json({ redirectTo: `/api/public/projects/${lookup.slug}` }, { status: 301, headers: { location: `/api/public/projects/${lookup.slug}` } });
  }
  return json(lookup.project, { headers: { "cache-control": "public, s-maxage=30, stale-while-revalidate=60" } });
});
