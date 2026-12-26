import "server-only";
import { db } from "@/server/db";

export const REFERRAL_COOKIE = "epc_ref";
export const REFERRAL_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
const TOKEN_RE = /^[A-Za-z0-9_-]{8,64}$/;

export type ReferralResolution = { token: string; target: string } | null;

/**
 * Resolves a referral token to a same-site landing path. Returns null (and counts nothing) for malformed, unknown or revoked
 * tokens and for links of partners who are no longer approved. The click counter is incremented atomically in SQL.
 */
export async function resolveReferralClick(token: string): Promise<ReferralResolution> {
  if (!TOKEN_RE.test(token)) return null;
  const counted = await db.referralLink.updateMany({
    where: { token, revokedAt: null, partner: { status: "APPROVED" } },
    data: { clicks: { increment: 1 } },
  });
  if (counted.count !== 1) return null;
  const link = await db.referralLink.findUnique({ where: { token }, select: { projectId: true, utm: true } });
  if (!link) return null;

  let path = "/";
  if (link.projectId) {
    const project = await db.project.findFirst({ where: { id: link.projectId, status: "PUBLISHED", deletedAt: null, publishedVersionId: { not: null }, slug: { not: null } }, select: { slug: true } });
    if (project?.slug) path = `/projects/${encodeURIComponent(project.slug)}`;
  }
  const utm = (link.utm ?? {}) as { source?: string; campaign?: string | null };
  const q = new URLSearchParams({ ref: token, utm_source: utm.source === "partner" ? "partner" : "referral", utm_medium: "referral" });
  if (utm.campaign) q.set("utm_campaign", String(utm.campaign).slice(0, 60));
  return { token, target: `${path}?${q}` };
}
