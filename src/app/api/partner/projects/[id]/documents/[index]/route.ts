import { HttpError, route } from "@/server/security/api";
import { sessionActor } from "@/features/partners/http";
import { readPartnerProjectDocument } from "@/server/services/partners";

export const GET = route(async (_req, { params }) => {
  const { id, index } = await params;
  const n = Number(index);
  if (!Number.isInteger(n) || n < 0) throw new HttpError(404, "not_found", "Document not found");
  const doc = await readPartnerProjectDocument(await sessionActor(), id!, n);
  const ext = doc.mimeType === "application/pdf" ? "pdf" : "bin";
  return new Response(new Uint8Array(doc.bytes), {
    headers: {
      "content-type": doc.mimeType,
      "content-disposition": `attachment; filename="document-${n + 1}.${ext}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
});
