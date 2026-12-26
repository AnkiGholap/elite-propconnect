import { route, json } from "@/server/security/api";
import { apiActor, ctxOf } from "../../../../admin/_lib/guard";
import { disconnectAccount } from "@/server/services/marketing-connections";

export const DELETE = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id } = await params;
  await disconnectAccount(actor, id!, ctxOf(req, requestId));
  return json({ ok: true });
});
