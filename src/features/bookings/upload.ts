import "server-only";
import { HttpError } from "@/server/security/api";

const MAX_REQUEST_BYTES = 11 * 1024 * 1024;

/** Reads a multipart upload form (file + title) with a size guard. */
export async function readDocumentForm(req: Request): Promise<{ bytes: Buffer; declaredMime: string; title: string }> {
  if (!req.headers.get("content-type")?.startsWith("multipart/form-data")) throw new HttpError(415, "unsupported_media_type", "Send multipart/form-data");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_REQUEST_BYTES) throw new HttpError(413, "payload_too_large", "File is too large");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(422, "validation_error", "A file is required", { file: "A file is required" });
  return { bytes: Buffer.from(await file.arrayBuffer()), declaredMime: file.type, title: String(form.get("title") ?? file.name ?? "") };
}

export function fileResponse(file: { bytes: Buffer; mime: string; ext: string; title: string }) {
  const safe = file.title.replace(/[^\w.-]+/g, "_").slice(0, 80) || "document";
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "content-type": file.mime,
      "content-disposition": `attachment; filename="${safe}.${file.ext}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
