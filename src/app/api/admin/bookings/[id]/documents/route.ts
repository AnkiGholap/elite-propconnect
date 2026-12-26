import { route, json } from "@/server/security/api";
import { apiActor, ctxOf } from "../../../_lib/guard";
import { addBookingDocument } from "@/server/services/bookings";
import { readDocumentForm } from "@/features/bookings/upload";

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  return json(await addBookingDocument(actor, "staff", (await params).id!, await readDocumentForm(req), ctxOf(req, requestId)), { status: 201 });
});
