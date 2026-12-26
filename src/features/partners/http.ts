import "server-only";
import { getActor } from "@/server/auth/session";
import { ForbiddenError, UnauthorizedError, type Actor } from "@/server/permissions";
import { HttpError } from "@/server/security/api";
import { clientIp } from "@/server/security/rate-limit";

export async function sessionActor(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) throw new UnauthorizedError();
  return actor;
}

/** Rejects cross-origin state-changing requests (cookies are SameSite=Lax; this is defence in depth). */
export function assertSameOrigin(req: Request) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ForbiddenError("Invalid origin");
  }
  if (originHost !== host) throw new ForbiddenError("Cross-origin request blocked");
}

export const reqCtx = (req: Request, requestId: string) => ({ ip: clientIp(req.headers), requestId });

export async function readJson(req: Request, maxBytes = 64 * 1024): Promise<unknown> {
  assertSameOrigin(req);
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new HttpError(413, "payload_too_large", "Request body too large");
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, "payload_too_large", "Request body too large");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "bad_request", "Malformed JSON");
  }
}

export const queryOf = (req: Request) => Object.fromEntries(new URL(req.url).searchParams);
