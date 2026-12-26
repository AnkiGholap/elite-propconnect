import { route, json } from "@/server/security/api";
import { queryOf, readJson, reqCtx, sessionActor } from "@/features/partners/http";
import { createPartnerLead, listPartnerLeads } from "@/server/services/leads";

export const GET = route(async (req) => {
  const { status, q, cursor, limit } = queryOf(req);
  return json(await listPartnerLeads(await sessionActor(), { status, q, cursor, limit: limit ? Number(limit) : undefined }));
});

export const POST = route(async (req, { requestId }) => {
  const actor = await sessionActor();
  const result = await createPartnerLead(actor, await readJson(req), reqCtx(req, requestId));
  if (result.outcome === "duplicate") {
    return json(
      { outcome: "duplicate", message: "This contact is already registered with an active owner, so a new lead was not created. You can ask the sales team to review it." },
      { status: 409 },
    );
  }
  return json(result, { status: result.outcome === "created" ? 201 : 200 });
});
