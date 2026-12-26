import { route, json } from "@/server/security/api";
import { apiActor, ctxOf } from "../../../_lib/guard";
import { deleteTower } from "@/server/services/inventory";

export const DELETE = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id } = await params;
  await deleteTower(actor, id!, ctxOf(req, requestId));
  return json({ ok: true });
});
