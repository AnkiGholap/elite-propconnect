import { route, json } from "@/server/security/api";
import { apiActor, ctxOf } from "../../../../_lib/guard";
import { removeContact } from "@/server/services/builders";

export const DELETE = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id, contactId } = await params;
  await removeContact(actor, id!, contactId!, ctxOf(req, requestId));
  return json({ ok: true });
});
