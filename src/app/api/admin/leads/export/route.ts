import { z } from "zod";
import { route } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "@/app/api/admin/_lib/guard";
import { exportLeadsFiltered } from "@/server/services/crm-admin";

export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  const { csv, count } = await exportLeadsFiltered(actor, await readJson(req, z.unknown(), 20_000), ctxOf(req, requestId));
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "x-export-count": String(count),
    },
  });
});
