import { route } from "@/server/security/api";
import { reqCtx, sessionActor } from "@/features/partners/http";
import { readBookingDocument } from "@/server/services/bookings";
import { fileResponse } from "@/features/bookings/upload";

export const GET = route(async (req, { params, requestId }) => {
  const actor = await sessionActor();
  const { id, docId } = await params;
  return fileResponse(await readBookingDocument(actor, "partner", id!, docId!, reqCtx(req, requestId)));
});
