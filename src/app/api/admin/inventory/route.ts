import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, pageParam } from "../_lib/guard";
import { listInventory } from "@/server/services/inventory";
import { UNIT_STATUSES } from "@/features/inventory/csv";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  const url = new URL(req.url);
  const projectId = z.string().min(1).parse(url.searchParams.get("projectId"));
  const status = z.enum(UNIT_STATUSES).safeParse(url.searchParams.get("status"));
  return json(
    await listInventory(actor, projectId, {
      status: status.success ? status.data : undefined,
      towerId: url.searchParams.get("towerId") ?? undefined,
      q: url.searchParams.get("q") ?? undefined,
      page: pageParam(url),
    }),
  );
});
