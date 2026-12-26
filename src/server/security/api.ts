import "server-only";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { ZodError } from "zod";
import { ForbiddenError, UnauthorizedError } from "@/server/permissions";
import { RateLimitError } from "@/server/security/rate-limit";
import { UploadError } from "@/server/storage";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string>) {
    super(message);
  }
}
export const notFound = (what = "Resource") => new HttpError(404, "not_found", `${what} not found`);
export const conflict = (message: string) => new HttpError(409, "conflict", message);

type Handler = (req: Request, ctx: { requestId: string; params: Promise<Record<string, string>> }) => Promise<Response>;

/** Wraps a route handler with request ID, typed error mapping and safe logging. */
export function route(handler: Handler) {
  return async (req: Request, routeCtx: { params: Promise<Record<string, string>> }) => {
    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    const respond = (status: number, code: string, message: string, extra?: object, headers?: HeadersInit) =>
      NextResponse.json({ error: { code, message, requestId, ...extra } }, { status, headers: { "x-request-id": requestId, ...headers } });
    try {
      const res = await handler(req, { requestId, params: routeCtx?.params ?? Promise.resolve({}) });
      res.headers.set("x-request-id", requestId);
      return res;
    } catch (e) {
      if (e instanceof ZodError) {
        const fields: Record<string, string> = {};
        for (const i of e.issues) fields[i.path.join(".") || "_"] ??= i.message;
        return respond(422, "validation_error", "Invalid input", { fields });
      }
      if (e instanceof UnauthorizedError) return respond(401, "unauthorized", e.message);
      if (e instanceof ForbiddenError) return respond(403, "forbidden", e.message);
      if (e instanceof RateLimitError) return respond(429, "rate_limited", e.message, undefined, { "retry-after": String(e.retryAfterSec) });
      if (e instanceof UploadError) return respond(422, "upload_invalid", e.message);
      if (e instanceof HttpError) return respond(e.status, e.code, e.message, e.fields ? { fields: e.fields } : undefined);
      console.error(JSON.stringify({ level: "error", requestId, message: e instanceof Error ? e.message : "unknown" }));
      return respond(500, "internal_error", "Unexpected error");
    }
  };
}

export const json = <T>(data: T, init?: ResponseInit) =>
  new NextResponse(JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? Number(v) : v)), {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
