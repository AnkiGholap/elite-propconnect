import { z } from "zod";
import { route } from "@/server/security/api";
import { rateLimit } from "@/server/security/rate-limit";
import { apiActor, ctxOf } from "../../_lib/guard";
import { exportUnitsCsv } from "@/server/services/inventory";

export const GET = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  const projectId = z.string().min(1).parse(new URL(req.url).searchParams.get("projectId"));
  await rateLimit(`inventory-export:${actor.userId}`, 10, 600);
  const csv = await exportUnitsCsv(actor, projectId, ctxOf(req, requestId));
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="inventory-${projectId}.csv"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
});
