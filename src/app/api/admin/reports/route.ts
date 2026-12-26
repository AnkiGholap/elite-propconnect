import { route, json } from "@/server/security/api";
import { apiActor } from "../_lib/guard";
import { getReport } from "@/server/services/finance-reports";
import { parseReportFilters } from "@/features/finance/filters";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  return json(await getReport(actor, parseReportFilters(Object.fromEntries(new URL(req.url).searchParams))), { headers: { "cache-control": "private, no-store" } });
});
