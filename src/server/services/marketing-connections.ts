import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, can, type Actor } from "@/server/permissions";
import { HttpError, notFound } from "@/server/security/api";
import { rateLimit } from "@/server/security/rate-limit";
import { PROVIDER_KEYS, PROVIDER_LABEL, type ProviderKey } from "@/features/marketing/constants";
import { getProvider } from "@/server/integrations/provider-registry";
import { getCredential, markConnection, recordHealth, saveSocialConnection } from "@/server/integrations/provider-store";
import { encryptionConfigured } from "@/server/integrations/crypto";
import type { IntegrationStatus, ProviderStatusSummary } from "@/server/integrations/provider";
import { TokenExpiredError } from "@/server/integrations/provider";
import { META_GRAPH_VERSION } from "@/server/integrations/meta/graph";
import { GOOGLE_ADS_API_VERSION } from "@/server/integrations/google-ads/adapter";
import { siteUrl } from "@/features/public/site";
import type { Ctx } from "./marketing-shared";

const STATE_TTL_MS = 10 * 60_000;
const sha = (v: string) => createHash("sha256").update(v).digest("hex");

export type ConnectAction =
  | { mode: "oauth"; enabled: boolean; disabledReason: string | null; label: string }
  | { mode: "check"; enabled: boolean; disabledReason: string | null; label: string };

export type ProviderCard = ProviderStatusSummary & {
  label: string;
  apiVersion: string | null;
  requiredEnv: string[];
  scopeNotes: { purpose: string; scopes: string[] }[];
  reviewNotes: string[];
  connect: ConnectAction;
  webhook: { url: string; verifyTokenConfigured: boolean; signingSecretConfigured: boolean; failedEvents: number } | null;
  capabilities: string[];
};

const REVIEW_NOTES: Record<ProviderKey, string[]> = {
  meta: [
    "Publishing, ads and lead retrieval need Meta app review (Advanced Access) and Business Verification before they work for accounts outside the app's own roles.",
    "Instagram publishing needs a professional (Business or Creator) account linked to a Facebook Page.",
    "Meta ads for homes are created in the Housing special ad category: no age, gender or postcode targeting, and a minimum location radius.",
    "Instagram fetches the image from APP_URL, so APP_URL must be a public HTTPS address.",
  ],
  whatsapp: [
    "Requires a WhatsApp Business Account, a registered phone number and message templates approved by WhatsApp.",
    "Only approved templates are sent, and only to contacts with a recorded WhatsApp marketing opt-in who have not opted out.",
    "WhatsApp Channel and Status have no publishing API; they use manual posting packs.",
  ],
  google_ads: [
    "Requires a Google Ads developer token (approved access level), OAuth client credentials and a refresh token for the managing account.",
    "Drafts are created paused. The account currency must be INR.",
  ],
};

const REQUIRED_ENV: Record<ProviderKey, string[]> = {
  meta: ["META_APP_ID", "META_APP_SECRET", "ENCRYPTION_KEY", "META_WEBHOOK_VERIFY_TOKEN", "META_AD_ACCOUNT_ID (ads)", "META_PAGE_ID (ads)", "META_LEAD_FORM_ID (lead ads)"],
  whatsapp: ["WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_BUSINESS_ACCOUNT_ID", "WHATSAPP_WEBHOOK_VERIFY_TOKEN"],
  google_ads: ["GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN", "GOOGLE_ADS_CUSTOMER_ID"],
};

const redirectUri = () => `${siteUrl()}/api/marketing/connections/meta/callback`;

function connectAction(key: ProviderKey, s: ProviderStatusSummary, actor: Actor): ConnectAction {
  const label = key === "meta" ? (s.status === "CONNECTED" ? "Reconnect" : "Connect") : "Verify connection";
  const mode = key === "meta" ? ("oauth" as const) : ("check" as const);
  if (!can(actor, "marketing:connect")) return { mode, enabled: false, disabledReason: "Your role cannot connect providers (marketing:connect is required).", label };
  if (s.status === "NOT_CONFIGURED") return { mode, enabled: false, disabledReason: s.reason ?? "Credentials are not configured.", label };
  if (key === "meta") {
    if (!new URL(redirectUri()).protocol.startsWith("https") && process.env.APP_ENV === "production") return { mode, enabled: false, disabledReason: "APP_URL must be HTTPS in production to complete Meta authorisation.", label };
    if (!process.env.META_WEBHOOK_VERIFY_TOKEN) return { mode, enabled: true, disabledReason: null, label };
  }
  return { mode, enabled: true, disabledReason: null, label };
}

export async function listProviders(actor: Actor | null): Promise<ProviderCard[]> {
  authorize(actor, "marketing:read");
  const failed = await db.providerWebhookEvent.groupBy({ by: ["provider"], where: { processedAt: null, error: { not: null } }, _count: true });
  const failedBy = new Map(failed.map((f) => [f.provider, f._count]));
  const out: ProviderCard[] = [];
  for (const key of PROVIDER_KEYS) {
    const adapter = getProvider(key);
    const s = await adapter.status();
    const webhookProvider = key === "meta" ? "meta" : key === "whatsapp" ? "whatsapp" : null;
    out.push({
      ...s,
      label: PROVIDER_LABEL[key],
      apiVersion: key === "meta" || key === "whatsapp" ? META_GRAPH_VERSION : GOOGLE_ADS_API_VERSION,
      requiredEnv: REQUIRED_ENV[key],
      scopeNotes: key === "meta" ? [...getProvider("meta").requiredScopes] : [],
      reviewNotes: REVIEW_NOTES[key],
      connect: connectAction(key, s, actor),
      capabilities: adapter.capabilities(),
      webhook: webhookProvider
        ? {
            url: `${siteUrl()}/api/webhooks/${webhookProvider}`,
            verifyTokenConfigured: webhookProvider === "meta" ? !!process.env.META_WEBHOOK_VERIFY_TOKEN : !!(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN ?? process.env.META_WEBHOOK_VERIFY_TOKEN),
            signingSecretConfigured: webhookProvider === "meta" ? !!process.env.META_APP_SECRET : !!(process.env.WHATSAPP_APP_SECRET ?? process.env.META_APP_SECRET),
            failedEvents: failedBy.get(webhookProvider) ?? 0,
          }
        : null,
    });
  }
  return out;
}

export async function startMetaOAuth(actor: Actor | null, ctx: Ctx = {}): Promise<{ url: string }> {
  authorize(actor, "marketing:connect");
  await rateLimit(`marketing:oauth:${actor.userId}`, 10, 600);
  const meta = getProvider("meta");
  const s = await meta.status();
  if (s.status === "NOT_CONFIGURED") throw new HttpError(409, "provider_unavailable", s.reason ?? "Meta is not configured");
  const state = randomBytes(24).toString("base64url");
  await db.idempotencyKey.create({ data: { key: `oauth:meta:${sha(state)}`, response: { userId: actor.userId, expiresAt: new Date(Date.now() + STATE_TTL_MS).toISOString() } } });
  await audit({ actorId: actor.userId, action: "marketing.connect.start", resource: "provider", resourceId: "meta", requestId: ctx.requestId, ip: ctx.ip });
  return { url: meta.buildAuthUrl(state, redirectUri()) };
}

export async function completeMetaOAuth(actor: Actor | null, input: { code: string; state: string }, ctx: Ctx = {}) {
  authorize(actor, "marketing:connect");
  const key = `oauth:meta:${sha(input.state)}`;
  const row = await db.idempotencyKey.findUnique({ where: { key } });
  const payload = row?.response as { userId?: string; expiresAt?: string } | null | undefined;
  await db.idempotencyKey.deleteMany({ where: { key } });
  if (!payload || payload.userId !== actor.userId || !payload.expiresAt || Date.parse(payload.expiresAt) < Date.now()) {
    throw new HttpError(400, "invalid_state", "The authorisation request expired or did not start here. Start again.");
  }
  if (!encryptionConfigured()) throw new HttpError(409, "provider_unavailable", "ENCRYPTION_KEY is not configured, so tokens cannot be stored.");
  const result = await getProvider("meta").completeOAuth(input.code, redirectUri());
  for (const a of result.accounts) {
    await saveSocialConnection({ channel: a.channel, externalId: a.externalId, label: a.label, accessToken: a.accessToken, expiresAt: a.expiresAt, scopes: a.scopes });
  }
  const pages = result.accounts.filter((a) => a.kind === "page" || a.kind === "instagram").length;
  await recordHealth("meta", pages ? "CONNECTED" : "PERMISSION_LIMITED", pages ? null : "Authorised, but no Facebook Page or Instagram professional account was granted.");
  await audit({ actorId: actor.userId, action: "marketing.connect.complete", resource: "provider", resourceId: "meta", meta: { accounts: result.accounts.length }, requestId: ctx.requestId, ip: ctx.ip });
  return { accounts: result.accounts.length };
}

/** Re-verifies credentials with the provider and records the honest result. */
export async function recheckProvider(actor: Actor | null, key: ProviderKey, ctx: Ctx = {}) {
  authorize(actor, "marketing:connect");
  await rateLimit(`marketing:recheck:${actor.userId}`, 20, 600);
  const adapter = getProvider(key);
  const before = await adapter.status();
  if (before.status === "NOT_CONFIGURED") throw new HttpError(409, "provider_unavailable", before.reason ?? "Not configured");

  if (key === "meta") {
    const meta = getProvider("meta");
    const rows = await db.socialConnection.findMany({ where: { channel: { in: ["INSTAGRAM", "FACEBOOK"] } } });
    let anyOk = false;
    let detail: string | null = null;
    for (const r of rows) {
      const cred = r.externalId ? await getCredential(r.channel, { externalId: r.externalId }) : null;
      if (!cred) {
        await markConnection(r.id, "ACTION_REQUIRED");
        detail = "A token expired. Reconnect the account.";
        continue;
      }
      try {
        const res = await meta.checkCredential(cred.credential);
        await db.socialConnection.update({ where: { id: r.id }, data: { status: res.ok ? "CONNECTED" : "ACTION_REQUIRED", tokenExpiresAt: res.expiresAt ?? r.tokenExpiresAt, lastCheckedAt: new Date() } });
        anyOk ||= res.ok;
        if (!res.ok) detail = res.detail;
      } catch (e) {
        await markConnection(r.id, e instanceof TokenExpiredError ? "ACTION_REQUIRED" : "FAILED");
        detail = e instanceof Error ? e.message : "Check failed";
      }
    }
    await recordHealth("meta", rows.length === 0 ? "CONFIGURED" : anyOk ? "CONNECTED" : "ACTION_REQUIRED", rows.length === 0 ? "No account connected yet." : detail);
  } else if (key === "whatsapp") {
    const r = await getProvider("whatsapp").checkConnection();
    await recordHealth("whatsapp", r.ok ? "CONNECTED" : "FAILED", r.detail);
  } else {
    const r = await getProvider("google_ads").checkConnection();
    await recordHealth("google_ads", r.ok ? "CONNECTED" : "FAILED", r.detail);
  }
  await audit({ actorId: actor.userId, action: "marketing.connect.recheck", resource: "provider", resourceId: key, requestId: ctx.requestId, ip: ctx.ip });
  return getProvider(key).status();
}

/** Flags a provider as needing re-authorisation after a token failure during a background operation. */
export async function flagActionRequired(key: ProviderKey, connectionId: string | null, detail: string) {
  if (connectionId) await markConnection(connectionId, "ACTION_REQUIRED");
  await recordHealth(key, "ACTION_REQUIRED" satisfies IntegrationStatus, detail);
}

export async function disconnectAccount(actor: Actor | null, connectionId: string, ctx: Ctx = {}) {
  authorize(actor, "marketing:connect");
  const row = await db.socialConnection.findUnique({ where: { id: connectionId }, select: { id: true, channel: true, accountLabel: true } });
  if (!row) throw notFound("Connection");
  await db.socialConnection.delete({ where: { id: connectionId } });
  await audit({ actorId: actor.userId, action: "marketing.connect.disconnect", resource: "social_connection", resourceId: connectionId, meta: { channel: row.channel, account: row.accountLabel }, requestId: ctx.requestId, ip: ctx.ip });
  const remaining = await db.socialConnection.count({ where: { channel: { in: ["INSTAGRAM", "FACEBOOK"] } } });
  if (remaining === 0) await recordHealth("meta", "CONFIGURED", "No account connected yet.");
}
