import { route, json } from "@/server/security/api";
import { queryOf, sessionActor } from "@/features/partners/http";
import { listPartnerProjects } from "@/server/services/partners";

export const GET = route(async (req) => {
  const { q, city } = queryOf(req);
  return json({ items: await listPartnerProjects(await sessionActor(), { q, city }) });
});
