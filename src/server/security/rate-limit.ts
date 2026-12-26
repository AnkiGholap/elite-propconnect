import "server-only";
import { db } from "@/server/db";

export class RateLimitError extends Error {
  readonly status = 429;
  constructor(public retryAfterSec: number) {
    super("Too many requests");
  }
}

/** DB-backed fixed-window limiter; atomic via upsert. Throws RateLimitError when exceeded. */
export async function rateLimit(key: string, limit: number, windowSec: number) {
  const now = new Date();
  const rows = await db.$queryRaw<{ count: number; windowStart: Date }[]>`
    INSERT INTO rate_limits ("key", "count", "windowStart") VALUES (${key}, 1, ${now})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN rate_limits."windowStart" < ${new Date(now.getTime() - windowSec * 1000)} THEN 1 ELSE rate_limits."count" + 1 END,
      "windowStart" = CASE WHEN rate_limits."windowStart" < ${new Date(now.getTime() - windowSec * 1000)} THEN ${now} ELSE rate_limits."windowStart" END
    RETURNING "count", "windowStart"`;
  const row = rows[0]!;
  if (row.count > limit) {
    const retry = Math.max(1, Math.ceil((row.windowStart.getTime() + windowSec * 1000 - now.getTime()) / 1000));
    throw new RateLimitError(retry);
  }
}

export function clientIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "unknown";
}
