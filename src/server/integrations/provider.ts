import "server-only";
import type { IntegrationStatusValue, ProviderKey } from "@/features/marketing/constants";

export type IntegrationStatus = IntegrationStatusValue;

export type Capability =
  | "social.instagram.publish"
  | "social.facebook.publish"
  | "ads.draft"
  | "ads.control"
  | "ads.metrics"
  | "leads.webhook"
  | "whatsapp.template.send"
  | "whatsapp.click_to_chat";

export type ProviderStatusSummary = {
  provider: ProviderKey;
  status: IntegrationStatus;
  /** Plain-language explanation shown next to the status. Null when CONNECTED. */
  reason: string | null;
  missingEnv: string[];
  lastCheckedAt: string | null;
  /** Account labels the status was derived from (never tokens). */
  accounts: { label: string; kind: string; status: IntegrationStatus; expiresAt: string | null; missingScopes: string[] }[];
};

export type ConnectionState = {
  id: string;
  channel: string;
  externalId: string | null;
  accountLabel: string;
  scopes: string[];
  status: IntegrationStatus;
  tokenExpiresAt: Date | null;
};

export type HealthState = { status: IntegrationStatus; detail: string | null; lastCheckedAt: Date | null };

/** Read access to persisted provider state. Defaults to the database; tests inject their own. */
export interface StateReader {
  health(provider: ProviderKey): Promise<HealthState | null>;
  connections(provider: ProviderKey): Promise<ConnectionState[]>;
}

export class ProviderUnavailableError extends Error {
  readonly status = 409;
  constructor(public provider: ProviderKey, public integrationStatus: IntegrationStatus, public reason: string) {
    super(reason);
  }
}

/** The provider rejected the credential; the connection must be re-authorised. */
export class TokenExpiredError extends Error {
  constructor(message = "The access token has expired or been revoked") {
    super(message);
  }
}

export class ProviderApiError extends Error {
  constructor(message: string, public httpStatus: number, public code: string | null, public retryable: boolean) {
    super(message);
  }
}

export interface ProviderAdapter {
  readonly key: ProviderKey;
  status(): Promise<ProviderStatusSummary>;
  capabilities(): Capability[];
}

export type Credential = { accessToken: string; externalId: string };

export type PublishRequest = {
  channel: "INSTAGRAM" | "FACEBOOK";
  idempotencyKey: string;
  caption: string;
  imageUrl: string;
  /** Publish as an Instagram Story (9:16) instead of a feed post. */
  asStory?: boolean;
  credential: Credential;
  /** Intermediate provider ids from an earlier attempt, so a retry resumes instead of duplicating. */
  resume?: { containerId?: string };
  onCheckpoint?: (state: { containerId: string }) => Promise<void>;
};
export type PublishResult = { remoteId: string; permalink: string | null };

export type AdLocation = { city: string; state: string; radiusKm: number | null };
export type CampaignDraftRequest = {
  name: string;
  objective: "LEADS" | "TRAFFIC" | "AWARENESS";
  dailyBudgetPaise: number;
  spendCapPaise: number;
  startsAt: Date | null;
  endsAt: Date | null;
  destinationUrl: string;
  locations: AdLocation[];
  keywords: string[];
  languages: string[];
  ads: { headline: string; body: string; imageUrl: string | null }[];
};
export type CampaignDraftResult = { remoteCampaignId: string; remoteIds: string[]; summary: string };

export type DailyMetric = { date: string; impressions: number; reach: number; clicks: number; spendPaise: number; conversions: number };

/** Paid-media operations. Implementations must create objects PAUSED and never start spend on their own. */
export interface AdPlatformAdapter {
  createCampaignDraft(req: CampaignDraftRequest, credential: Credential): Promise<CampaignDraftResult>;
  setCampaignStatus(remoteId: string, state: "ACTIVE" | "PAUSED", credential: Credential): Promise<void>;
  fetchDailyMetrics(remoteId: string, from: string, to: string, credential: Credential): Promise<DailyMetric[]>;
}

export type OAuthResult = {
  accounts: { channel: "INSTAGRAM" | "FACEBOOK"; externalId: string; label: string; kind: "page" | "instagram" | "user"; accessToken: string; expiresAt: Date | null; scopes: string[] }[];
};

export interface MetaAdapter extends ProviderAdapter, AdPlatformAdapter {
  readonly requiredScopes: { purpose: string; scopes: string[] }[];
  buildAuthUrl(state: string, redirectUri: string): string;
  completeOAuth(code: string, redirectUri: string): Promise<OAuthResult>;
  publishPost(req: PublishRequest): Promise<PublishResult>;
  fetchLeadDetails(leadgenId: string, pageAccessToken: string): Promise<MetaLeadDetails>;
  checkCredential(credential: Credential): Promise<{ ok: boolean; detail: string; expiresAt: Date | null; missingScopes: string[] }>;
}

export type MetaLeadDetails = {
  id: string;
  createdTime: string | null;
  formId: string | null;
  adId: string | null;
  adsetId: string | null;
  campaignId: string | null;
  fields: Record<string, string>;
  /** Names and answers of custom disclaimer checkboxes, when the form has them. */
  disclaimerResponses: { key: string; checked: boolean }[];
};

export type WhatsAppTemplate = { name: string; language: string; status: string; category: string };

export interface WhatsAppAdapter extends ProviderAdapter {
  checkConnection(): Promise<{ ok: boolean; detail: string }>;
  listTemplates(): Promise<WhatsAppTemplate[]>;
  sendTemplate(req: { toPhoneDigits: string; templateName: string; language: string; bodyParams: string[]; idempotencyKey: string }): Promise<{ remoteId: string }>;
}

export interface GoogleAdsAdapter extends ProviderAdapter, AdPlatformAdapter {
  checkConnection(): Promise<{ ok: boolean; detail: string }>;
}

type SummaryInput = {
  provider: ProviderKey;
  missingEnv: string[];
  health: HealthState | null;
  connections: ConnectionState[];
  /** When true the provider needs at least one authorised account in addition to env credentials. */
  needsAccount: boolean;
  requiredScopes?: string[];
  now?: Date;
};

const fmt = (d: Date) => d.toISOString().slice(0, 10);

/** Derives the honest integration status from env, persisted health and connected accounts. */
export function summariseStatus(i: SummaryInput): ProviderStatusSummary {
  const now = i.now ?? new Date();
  const base = { provider: i.provider, missingEnv: i.missingEnv, lastCheckedAt: i.health?.lastCheckedAt?.toISOString() ?? null };
  const accounts = i.connections.map((c) => {
    const expired = c.tokenExpiresAt !== null && c.tokenExpiresAt.getTime() <= now.getTime();
    const missingScopes = (i.requiredScopes ?? []).filter((s) => !c.scopes.includes(s));
    return {
      label: c.accountLabel,
      kind: c.channel,
      status: expired ? ("ACTION_REQUIRED" as const) : c.status,
      expiresAt: c.tokenExpiresAt?.toISOString() ?? null,
      missingScopes,
    };
  });
  if (i.missingEnv.length) return { ...base, status: "NOT_CONFIGURED", reason: `Missing environment variables: ${i.missingEnv.join(", ")}.`, accounts: [] };

  if (i.needsAccount) {
    if (accounts.length === 0) return { ...base, status: "CONFIGURED", reason: "Credentials are present but no account is connected yet.", accounts };
    const usable = accounts.filter((a) => a.status === "CONNECTED");
    if (usable.length === 0) {
      const expired = accounts.find((a) => a.status === "ACTION_REQUIRED");
      if (expired) return { ...base, status: "ACTION_REQUIRED", reason: `The access token for ${expired.label} expired${expired.expiresAt ? ` on ${fmt(new Date(expired.expiresAt))}` : ""}. Reconnect the account.`, accounts };
      return { ...base, status: "FAILED", reason: i.health?.detail ?? "The connected account failed its last check.", accounts };
    }
    const limited = usable.filter((a) => a.missingScopes.length);
    if (limited.length === usable.length) return { ...base, status: "PERMISSION_LIMITED", reason: `Missing permissions: ${[...new Set(limited.flatMap((a) => a.missingScopes))].join(", ")}. Reconnect and approve them.`, accounts };
    if (i.health?.status === "FAILED") return { ...base, status: "FAILED", reason: i.health.detail ?? "The last connection check failed.", accounts };
    return { ...base, status: "CONNECTED", reason: null, accounts };
  }

  if (!i.health) return { ...base, status: "CONFIGURED", reason: "Credentials are present. Run a connection check to verify them.", accounts };
  const reason = i.health.status === "CONNECTED" ? null : i.health.detail ?? "The last connection check did not succeed.";
  return { ...base, status: i.health.status, reason, accounts };
}

export const missingEnv = (names: string[], env: NodeJS.ProcessEnv = process.env) => names.filter((n) => !env[n]?.trim());
