import { route } from "@/server/security/api";
import { apiActor, ctxOf } from "@/app/api/admin/_lib/guard";
import { readKycDocument } from "@/server/services/partners";
import { assertKycDocOfPartner } from "@/server/services/crm-admin";
import { KYC_ALLOWED_MIME } from "@/features/partners/schema";

export const dynamic = "force-dynamic";

/** Streams a private KYC file to an authorised reviewer; every read is audited by the service. */
export const GET = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id, docId } = await params;
  await assertKycDocOfPartner(actor, id!, docId!);
  const doc = await readKycDocument(actor, docId!, ctxOf(req, requestId));
  const known = KYC_ALLOWED_MIME.includes(doc.mimeType);
  return new Response(new Uint8Array(doc.bytes), {
    headers: {
      "content-type": known ? doc.mimeType : "application/octet-stream",
      "content-disposition": `${known ? "inline" : "attachment"}; filename="kyc-${docId}"`,
      "content-length": String(doc.bytes.length),
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
});
