import { z } from "zod";
import { route, json, notFound } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../../admin/_lib/guard";
import { activateCampaign, approveCampaign, createProviderDraft, endCampaign, pauseCampaign, returnCampaign, submitCampaign, syncCampaignMetricsAction } from "@/server/services/marketing-campaigns";

const ACTIONS = new Set(["submit", "approve", "return", "provider-draft", "activate", "resume", "pause", "end", "sync"]);
const NO_BODY = new Set(["submit", "approve", "provider-draft", "pause", "end", "sync"]);

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id, action } = await params;
  if (!ACTIONS.has(action!)) throw notFound("Action");
  const ctx = ctxOf(req, requestId);
  const body = NO_BODY.has(action!) ? null : await readJson(req, z.unknown());
  switch (action) {
    case "submit":
      return json(await submitCampaign(actor, id!, ctx));
    case "approve":
      return json(await approveCampaign(actor, id!, ctx));
    case "return":
      return json(await returnCampaign(actor, id!, body, ctx));
    case "provider-draft":
      return json(await createProviderDraft(actor, id!, ctx));
    case "activate":
    case "resume":
      return json(await activateCampaign(actor, id!, body, ctx));
    case "pause":
      return json(await pauseCampaign(actor, id!, ctx));
    case "end":
      return json(await endCampaign(actor, id!, ctx));
    default:
      return json(await syncCampaignMetricsAction(actor, id!));
  }
});
