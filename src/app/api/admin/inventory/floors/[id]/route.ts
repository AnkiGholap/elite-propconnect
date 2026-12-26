import { route, json } from "@/server/security/api";
import { apiActor, ctxOf } from "../../../_lib/guard";
import { deleteFloor } from "@/server/services/inventory";

export const DELETE = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id } = await params;
  await deleteFloor(actor, id!, ctxOf(req, requestId));
  return json({ ok: true });
});
