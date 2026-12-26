import { route, json } from "@/server/security/api";
import { readJson, reqCtx, sessionActor } from "@/features/partners/http";
import { listPartnerBookings, requestPartnerBooking } from "@/server/services/bookings";

export const GET = route(async () => json(await listPartnerBookings(await sessionActor())));

export const POST = route(async (req, { requestId }) => {
  const actor = await sessionActor();
  return json(await requestPartnerBooking(actor, await readJson(req), reqCtx(req, requestId)), { status: 201 });
});
