import { route, json } from "@/server/security/api";
import { apiActor } from "../../admin/_lib/guard";
import { listWebhookEvents } from "@/server/services/marketing-webhooks";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  const failedOnly = new URL(req.url).searchParams.get("failed") === "true";
  return json({ events: await listWebhookEvents(actor, { failedOnly }) });
});
