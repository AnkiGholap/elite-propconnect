import { RateLimitError, clientIp, rateLimit } from "@/server/security/rate-limit";
import { REFERRAL_COOKIE, REFERRAL_COOKIE_MAX_AGE, resolveReferralClick } from "@/server/services/referrals";

export const dynamic = "force-dynamic";

const redirect = (location: string, cookie?: string) => {
  const headers = new Headers({ location, "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" });
  if (cookie) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
};

/** Referral entry point. The destination is built server-side from stored data only; no request value is ever used as a redirect target. */
export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  try {
    await rateLimit(`ref:${clientIp(req.headers)}`, 120, 60);
  } catch (e) {
    if (e instanceof RateLimitError) return new Response("Too many requests", { status: 429, headers: { "retry-after": String(e.retryAfterSec), "cache-control": "no-store" } });
    throw e;
  }

  const resolved = await resolveReferralClick(token).catch(() => null);
  if (!resolved) return redirect("/");

  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const cookie = `${REFERRAL_COOKIE}=${encodeURIComponent(resolved.token)}; Path=/; Max-Age=${REFERRAL_COOKIE_MAX_AGE}; SameSite=Lax; HttpOnly${secure}`;
  return redirect(resolved.target, cookie);
}
