import { route, json, HttpError } from "@/server/security/api";
import { authorize } from "@/server/permissions";
import { rateLimit } from "@/server/security/rate-limit";
import { getStorage, validateUpload } from "@/server/storage";
import { audit } from "@/server/audit";
import { apiActor, ctxOf } from "../admin/_lib/guard";
import { PURPOSES, type PurposeKey } from "./_purposes";

export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  if (!req.headers.get("content-type")?.startsWith("multipart/form-data")) throw new HttpError(415, "unsupported_media_type", "Send multipart/form-data");
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > 21 * 1024 * 1024) throw new HttpError(413, "payload_too_large", "File is too large");

  await rateLimit(`upload:${actor.userId}`, 60, 600);
  const form = await req.formData();
  const purposeKey = String(form.get("purpose") ?? "");
  if (!Object.hasOwn(PURPOSES, purposeKey)) throw new HttpError(422, "validation_error", "Unknown upload purpose", { purpose: "Unknown upload purpose" });
  const purpose = PURPOSES[purposeKey as PurposeKey];
  authorize(actor, purpose.permission);

  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(422, "validation_error", "A file is required", { file: "A file is required" });
  const bytes = Buffer.from(await file.arrayBuffer());
  const { mime, ext } = validateUpload(bytes, file.type, { maxBytes: purpose.maxBytes, allow: [...purpose.allow] });

  const stored = await getStorage().put({ bytes, mimeType: mime, prefix: purpose.prefix, ext, isPublic: purpose.isPublic });
  await audit({ actorId: actor.userId, action: "upload.create", resource: "upload", resourceId: stored.key, meta: { purpose: purposeKey, bytes: stored.sizeBytes }, ...ctxOf(req, requestId) });
  return json({ key: stored.key, mimeType: stored.mimeType, sizeBytes: stored.sizeBytes, isPublic: purpose.isPublic }, { status: 201 });
});
