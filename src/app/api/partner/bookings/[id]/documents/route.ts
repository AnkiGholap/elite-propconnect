import { route, json } from "@/server/security/api";
import { assertSameOrigin, reqCtx, sessionActor } from "@/features/partners/http";
import { addBookingDocument } from "@/server/services/bookings";
import { readDocumentForm } from "@/features/bookings/upload";

export const POST = route(async (req, { params, requestId }) => {
  assertSameOrigin(req);
  const actor = await sessionActor();
  return json(await addBookingDocument(actor, "partner", (await params).id!, await readDocumentForm(req), reqCtx(req, requestId)), { status: 201 });
});
