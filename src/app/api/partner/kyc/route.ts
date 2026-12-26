import { HttpError, route, json } from "@/server/security/api";
import { assertSameOrigin, reqCtx, sessionActor } from "@/features/partners/http";
import { KYC_MAX_BYTES } from "@/features/partners/schema";
import { uploadKycDocument } from "@/server/services/partners";

export const POST = route(async (req, { requestId }) => {
  assertSameOrigin(req);
  const actor = await sessionActor();
  if (Number(req.headers.get("content-length") ?? 0) > KYC_MAX_BYTES + 256 * 1024) throw new HttpError(413, "payload_too_large", "File is too large");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const docType = form?.get("docType");
  if (!(file instanceof File) || typeof docType !== "string") throw new HttpError(422, "validation_error", "Invalid input", { file: "Choose a file and a document type" });
  const bytes = Buffer.from(await file.arrayBuffer());
  const doc = await uploadKycDocument(actor, { bytes, declaredMime: file.type, docType }, reqCtx(req, requestId));
  return json(doc, { status: 201 });
});
