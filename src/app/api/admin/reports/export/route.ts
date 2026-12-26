import { route } from "@/server/security/api";
import { apiActor, ctxOf } from "../../_lib/guard";
import { exportReportCsv } from "@/server/services/finance-reports";
import { parseReportFilters } from "@/features/finance/filters";

export const GET = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  const csv = await exportReportCsv(actor, parseReportFilters(Object.fromEntries(new URL(req.url).searchParams)), ctxOf(req, requestId));
  return new Response(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="report.csv"', "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
});
