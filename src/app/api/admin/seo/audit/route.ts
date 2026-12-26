import { route, json } from "@/server/security/api";
import { apiActor, ctxOf } from "../../_lib/guard";
import { getLastAudit, runSiteAudit } from "@/server/services/seo";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = route(async (req) => json(await getLastAudit(await apiActor(req))));

export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  return json(await runSiteAudit(actor, ctxOf(req, requestId)));
});
