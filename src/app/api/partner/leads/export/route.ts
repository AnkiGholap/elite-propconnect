import { route } from "@/server/security/api";
import { reqCtx, sessionActor } from "@/features/partners/http";
import { exportPartnerLeads } from "@/server/services/leads";

export const GET = route(async (req, { requestId }) => {
  const csv = await exportPartnerLeads(await sessionActor(), reqCtx(req, requestId));
  return new Response(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=\"my-leads.csv\"", "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
});
