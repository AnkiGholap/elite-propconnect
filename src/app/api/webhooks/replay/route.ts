import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../admin/_lib/guard";
import { replayWebhookEvent } from "@/server/services/marketing-webhooks";

const body = z.object({ eventId: z.string().min(1).max(64) });

/** Staff-only: re-runs processing of a stored webhook event that previously failed. */
export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  const { eventId } = await readJson(req, body);
  return json(await replayWebhookEvent(actor, eventId, ctxOf(req, requestId)));
});
