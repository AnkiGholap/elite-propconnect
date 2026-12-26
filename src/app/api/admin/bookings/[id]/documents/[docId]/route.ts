import { route } from "@/server/security/api";
import { apiActor, ctxOf } from "../../../../_lib/guard";
import { readBookingDocument } from "@/server/services/bookings";
import { fileResponse } from "@/features/bookings/upload";

export const GET = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id, docId } = await params;
  return fileResponse(await readBookingDocument(actor, "staff", id!, docId!, ctxOf(req, requestId)));
});
