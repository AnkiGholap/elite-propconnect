import { route } from "@/server/security/api";
import { reqCtx, sessionActor } from "@/features/partners/http";
import { partnerStatementCsv } from "@/server/services/commissions";

export const GET = route(async (req, { requestId }) => {
  const csv = await partnerStatementCsv(await sessionActor(), reqCtx(req, requestId));
  return new Response(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="commission-statement.csv"', "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
});
