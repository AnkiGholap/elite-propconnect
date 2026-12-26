import "server-only";
import { z } from "zod";
import { getActor } from "@/server/auth/session";
import { UnauthorizedError, type Actor } from "@/server/permissions";
import { HttpError } from "@/server/security/api";
import { clientIp } from "@/server/security/rate-limit";
import type { Ctx } from "@/server/services/projects";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/** Rejects cross-site state-changing requests (cookie-authenticated API). */
export function assertSameOrigin(req: Request) {
  if (SAFE.has(req.method)) return;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const origin = req.headers.get("origin");
  if (origin) {
    let ok = false;
    try {
      ok = new URL(origin).host === host;
    } catch {
      ok = false;
    }
    if (!ok) throw new HttpError(403, "forbidden", "Cross-origin request blocked");
    return;
  }
  const site = req.headers.get("sec-fetch-site");
  if (site !== "same-origin" && site !== "none") throw new HttpError(403, "forbidden", "Cross-origin request blocked");
}

/** Session actor for an API request; service layer performs the permission check. */
export async function apiActor(req: Request): Promise<Actor> {
  assertSameOrigin(req);
  const actor = await getActor();
  if (!actor) throw new UnauthorizedError();
  return actor;
}

export const ctxOf = (req: Request, requestId: string): Ctx => ({ requestId, ip: clientIp(req.headers) });

export async function readJson<S extends z.ZodType>(req: Request, schema: S, maxBytes = 1_500_000): Promise<z.output<S>> {
  if (!req.headers.get("content-type")?.includes("application/json")) throw new HttpError(415, "unsupported_media_type", "Send application/json");
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new HttpError(413, "payload_too_large", "Request body is too large");
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, "payload_too_large", "Request body is too large");
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, "bad_request", "Malformed JSON");
  }
  return schema.parse(body);
}

export const pageParam = (url: URL, key = "page") => {
  const n = Number(url.searchParams.get(key));
  return Number.isInteger(n) && n > 0 ? n : 1;
};
