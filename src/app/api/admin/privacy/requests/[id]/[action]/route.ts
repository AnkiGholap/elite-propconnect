import { route, json, HttpError } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../../_lib/guard";
import { handleActionSchema } from "@/features/privacy/schema";
import { completeAccess, exportDataPackage, rejectRequest, runDeletion, runOptOut } from "@/server/services/privacy";

export const dynamic = "force-dynamic";

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id, action } = await params;
  const ctx = ctxOf(req, requestId);
  if (action === "export") return json(await exportDataPackage(actor, id!, ctx), { headers: { "cache-control": "no-store" } });
  const { note } = await readJson(req, handleActionSchema);
  switch (action) {
    case "delete":
      return json(await runDeletion(actor, id!, note, ctx));
    case "optout":
      return json(await runOptOut(actor, id!, note, ctx));
    case "complete-access":
      await completeAccess(actor, id!, note, ctx);
      return json({ ok: true });
    case "reject":
      await rejectRequest(actor, id!, note, ctx);
      return json({ ok: true });
    default:
      throw new HttpError(404, "not_found", "Unknown action");
  }
});
