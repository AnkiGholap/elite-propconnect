import { route, json, HttpError } from "@/server/security/api";
import { authorize } from "@/server/permissions";
import { rateLimit } from "@/server/security/rate-limit";
import { getStorage, validateUpload } from "@/server/storage";
import { audit } from "@/server/audit";
import { apiActor, ctxOf } from "../../admin/_lib/guard";
import { CREATIVE_FORMATS } from "@/features/marketing/constants";
import { readImageSize } from "@/features/marketing/image";

const MAX_BYTES = 8 * 1024 * 1024;

/** Stores a composed creative (PNG or JPEG at an exact export size) in the public bucket. */
export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  authorize(actor, "marketing:draft");
  if (!req.headers.get("content-type")?.startsWith("multipart/form-data")) throw new HttpError(415, "unsupported_media_type", "Send multipart/form-data");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES + 1024 * 1024) throw new HttpError(413, "payload_too_large", "File is too large");
  await rateLimit(`marketing:asset:${actor.userId}`, 60, 600);
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(422, "validation_error", "A file is required", { file: "A file is required" });
  const bytes = Buffer.from(await file.arrayBuffer());
  const { mime, ext } = validateUpload(bytes, file.type, { maxBytes: MAX_BYTES, allow: ["image/png", "image/jpeg"] });
  const size = readImageSize(bytes);
  const format = Object.entries(CREATIVE_FORMATS).find(([, f]) => f.width === size?.width && f.height === size?.height);
  if (!format) throw new HttpError(422, "validation_error", "The image must be exactly 1080x1080, 1080x1350 or 1080x1920.", { file: "Unsupported image size" });
  const stored = await getStorage().put({ bytes, mimeType: mime, prefix: "marketing-creatives", ext, isPublic: true });
  await audit({ actorId: actor.userId, action: "marketing.asset.upload", resource: "upload", resourceId: stored.key, meta: { format: format[0], bytes: stored.sizeBytes }, ...ctxOf(req, requestId) });
  return json({ key: stored.key, mimeType: stored.mimeType, sizeBytes: stored.sizeBytes, format: format[0] }, { status: 201 });
});
