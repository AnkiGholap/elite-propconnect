import { route, json } from "@/server/security/api";
import { readJson, reqCtx, sessionActor } from "@/features/partners/http";
import { cancelPartnerBooking, getPartnerBooking } from "@/server/services/bookings";

export const GET = route(async (_req, { params }) => json(await getPartnerBooking(await sessionActor(), (await params).id!)));

export const PATCH = route(async (req, { params, requestId }) => {
  const actor = await sessionActor();
  return json(await cancelPartnerBooking(actor, (await params).id!, await readJson(req), reqCtx(req, requestId)));
});
