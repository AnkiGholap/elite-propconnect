import { HttpError } from "@/server/security/api";

const MAX_BODY_BYTES = 16 * 1024;

/** Requires JSON content-type (forces a CORS preflight cross-origin) and bounds the body size. */
export async function readJsonBody(req: Request): Promise<unknown> {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "unsupported_media_type", "Content-Type must be application/json");
  }
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, "payload_too_large", "Request body is too large");
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "bad_request", "Malformed JSON");
  }
}
