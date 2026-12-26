import { z } from "zod";
import { route, json, notFound } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../../admin/_lib/guard";
import { approvePost, cancelPost, confirmManualPost, rejectPost, reschedulePost, schedulePost, submitPost } from "@/server/services/marketing-posts";

const ACTIONS = new Set(["submit", "approve", "reject", "schedule", "reschedule", "retry", "cancel", "confirm-manual"]);

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id, action } = await params;
  if (!ACTIONS.has(action!)) throw notFound("Action");
  const ctx = ctxOf(req, requestId);
  const body = action === "submit" || action === "approve" ? null : await readJson(req, z.unknown());
  switch (action) {
    case "submit":
      return json(await submitPost(actor, id!, ctx));
    case "approve":
      return json(await approvePost(actor, id!, ctx));
    case "reject":
      return json(await rejectPost(actor, id!, body, ctx));
    case "schedule":
    case "retry":
      return json(await schedulePost(actor, id!, body, ctx));
    case "reschedule":
      return json(await reschedulePost(actor, id!, body, ctx));
    case "cancel":
      return json(await cancelPost(actor, id!, body ?? {}, ctx));
    default:
      return json(await confirmManualPost(actor, id!, body, ctx));
  }
});
