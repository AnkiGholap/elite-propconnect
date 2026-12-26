import "server-only";
import type { Capability, CampaignDraftRequest, CampaignDraftResult, Credential, DailyMetric, GoogleAdsAdapter, StateReader } from "../provider";
import { ProviderApiError, TokenExpiredError, missingEnv, summariseStatus } from "../provider";
import { dbStateReader } from "../provider-store";

/** Pinned Google Ads API version. Review against Google's sunset schedule before each release. */
export const GOOGLE_ADS_API_VERSION = "v21";
export const GOOGLE_ADS_ENV = ["GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN", "GOOGLE_ADS_CUSTOMER_ID"];

type Env = NodeJS.ProcessEnv;
const TIMEOUT_MS = 25_000;
const MICROS_PER_PAISE = 10_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10).replaceAll("-", "");

type GErr = { error?: { status?: string; message?: string; code?: number } };

export class GoogleAdsRestAdapter implements GoogleAdsAdapter {
  readonly key = "google_ads" as const;
  private tokenCache: { token: string; expiresAt: number } | null = null;

  constructor(private env: Env = process.env, private reader: StateReader = dbStateReader) {}

  async status() {
    const health = await this.reader.health("google_ads");
    return summariseStatus({ provider: "google_ads", missingEnv: missingEnv(GOOGLE_ADS_ENV, this.env), health, connections: [], needsAccount: false });
  }

  capabilities(): Capability[] {
    return missingEnv(GOOGLE_ADS_ENV, this.env).length === 0 ? ["ads.draft", "ads.control", "ads.metrics"] : [];
  }

  private get customerId() {
    return (this.env.GOOGLE_ADS_CUSTOMER_ID ?? "").replaceAll("-", "");
  }

  private async accessToken(): Promise<string> {
    if (this.tokenCache && this.tokenCache.expiresAt > Date.now() + 60_000) return this.tokenCache.token;
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.env.GOOGLE_ADS_CLIENT_ID ?? "",
        client_secret: this.env.GOOGLE_ADS_CLIENT_SECRET ?? "",
        refresh_token: this.env.GOOGLE_ADS_REFRESH_TOKEN ?? "",
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch(() => null);
    if (!res) throw new ProviderApiError("Could not reach Google's token endpoint.", 0, null, true);
    const body = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number; error?: string } | null;
    if (!res.ok || !body?.access_token) throw new TokenExpiredError(`Google rejected the refresh token${body?.error ? ` (${body.error})` : ""}`);
    this.tokenCache = { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
    return body.access_token;
  }

  private async call<T>(path: string, body: unknown): Promise<T> {
    const token = await this.accessToken();
    let res: Response;
    try {
      res = await fetch(`https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${this.customerId}/${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "developer-token": this.env.GOOGLE_ADS_DEVELOPER_TOKEN ?? "",
          "content-type": "application/json",
          ...(this.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID ? { "login-customer-id": this.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID.replaceAll("-", "") } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
    } catch {
      throw new ProviderApiError("Google Ads request failed (network).", 0, null, true);
    }
    const data = (await res.json().catch(() => null)) as (GErr & T) | null;
    if (res.ok && data) return data as T;
    if (res.status === 401) {
      this.tokenCache = null;
      throw new TokenExpiredError(data?.error?.message);
    }
    throw new ProviderApiError(data?.error?.message ?? `Google Ads responded with HTTP ${res.status}`, res.status, data?.error?.status ?? null, res.status >= 500 || res.status === 429);
  }

  async checkConnection() {
    try {
      const r = await this.call<{ results?: { customer?: { descriptiveName?: string; currencyCode?: string } }[] }>("googleAds:search", { query: "SELECT customer.descriptive_name, customer.currency_code FROM customer LIMIT 1" });
      const c = r.results?.[0]?.customer;
      if (c?.currencyCode && c.currencyCode !== "INR") return { ok: false, detail: `The account currency is ${c.currencyCode}; INR is required.` };
      return { ok: true, detail: `Connected to ${c?.descriptiveName ?? "customer account"}` };
    } catch (e) {
      return { ok: false, detail: e instanceof Error ? e.message : "Check failed" };
    }
  }

  async createCampaignDraft(req: CampaignDraftRequest): Promise<CampaignDraftResult> {
    if (req.keywords.length === 0) throw new ProviderApiError("At least one keyword is required.", 422, null, false);
    const cpcMicros = Math.max(1, Number(this.env.GOOGLE_ADS_DEFAULT_CPC_PAISE ?? 1000)) * MICROS_PER_PAISE;
    const stamp = Date.now().toString(36);
    const budget = await this.call<{ results: { resourceName: string }[] }>("campaignBudgets:mutate", {
      operations: [{ create: { name: `${req.name} budget ${stamp}`, amountMicros: String(req.dailyBudgetPaise * MICROS_PER_PAISE), deliveryMethod: "STANDARD", explicitlyShared: false } }],
    });
    const campaign = await this.call<{ results: { resourceName: string }[] }>("campaigns:mutate", {
      operations: [
        {
          create: {
            name: req.name,
            status: "PAUSED",
            advertisingChannelType: "SEARCH",
            campaignBudget: budget.results[0]!.resourceName,
            manualCpc: {},
            networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false },
            containsEuPoliticalAdvertising: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
            ...(req.startsAt ? { startDate: ymd(req.startsAt) } : {}),
            ...(req.endsAt ? { endDate: ymd(req.endsAt) } : {}),
          },
        },
      ],
    });
    const campaignName = campaign.results[0]!.resourceName;
    const ids = [campaignName];

    for (const l of req.locations) {
      const s = await this.call<{ geoTargetConstantSuggestions?: { geoTargetConstant: { resourceName: string; name: string; targetType?: string } }[] }>("geoTargetConstants:suggest", {
        locale: "en",
        countryCode: "IN",
        locationNames: { names: [l.city] },
      });
      const hit = s.geoTargetConstantSuggestions?.[0]?.geoTargetConstant;
      if (!hit) throw new ProviderApiError(`Google Ads does not recognise the location ${l.city}.`, 422, null, false);
      await this.call("campaignCriteria:mutate", { operations: [{ create: { campaign: campaignName, location: { geoTargetConstant: hit.resourceName } } }] });
    }

    const group = await this.call<{ results: { resourceName: string }[] }>("adGroups:mutate", {
      operations: [{ create: { name: `${req.name} ad group`, campaign: campaignName, status: "PAUSED", type: "SEARCH_STANDARD", cpcBidMicros: String(cpcMicros) } }],
    });
    const groupName = group.results[0]!.resourceName;
    ids.push(groupName);
    await this.call("adGroupCriteria:mutate", {
      operations: req.keywords.map((text) => ({ create: { adGroup: groupName, status: "ENABLED", keyword: { text, matchType: "PHRASE" } } })),
    });
    const ad = await this.call<{ results: { resourceName: string }[] }>("adGroupAds:mutate", {
      operations: [
        {
          create: {
            adGroup: groupName,
            status: "PAUSED",
            ad: {
              finalUrls: [req.destinationUrl],
              responsiveSearchAd: {
                headlines: req.ads.map((a) => ({ text: a.headline })),
                descriptions: req.ads.map((a) => ({ text: a.body })),
              },
            },
          },
        },
      ],
    });
    ids.push(ad.results[0]!.resourceName);
    return { remoteCampaignId: campaignName, remoteIds: ids, summary: `Created PAUSED Google Ads search campaign ${campaignName} with 1 ad group, ${req.keywords.length} keyword(s) and a responsive search ad.` };
  }

  async setCampaignStatus(remoteId: string, state: "ACTIVE" | "PAUSED", _credential?: Credential): Promise<void> {
    void _credential;
    if (!/^customers\/\d+\/campaigns\/\d+$/.test(remoteId)) throw new ProviderApiError("Invalid campaign reference", 422, null, false);
    const status = state === "ACTIVE" ? "ENABLED" : "PAUSED";
    if (state === "ACTIVE") {
      const q = await this.call<{ results?: { adGroup?: { resourceName: string } }[] }>("googleAds:search", { query: `SELECT ad_group.resource_name FROM ad_group WHERE campaign.resource_name = '${remoteId}'` });
      const groups = (q.results ?? []).map((r) => r.adGroup?.resourceName).filter((n): n is string => !!n);
      if (groups.length) await this.call("adGroups:mutate", { operations: groups.map((resourceName) => ({ updateMask: "status", update: { resourceName, status: "ENABLED" } })) });
      const ads = await this.call<{ results?: { adGroupAd?: { resourceName: string } }[] }>("googleAds:search", { query: `SELECT ad_group_ad.resource_name FROM ad_group_ad WHERE campaign.resource_name = '${remoteId}'` });
      const adNames = (ads.results ?? []).map((r) => r.adGroupAd?.resourceName).filter((n): n is string => !!n);
      if (adNames.length) await this.call("adGroupAds:mutate", { operations: adNames.map((resourceName) => ({ updateMask: "status", update: { resourceName, status: "ENABLED" } })) });
    }
    await this.call("campaigns:mutate", { operations: [{ updateMask: "status", update: { resourceName: remoteId, status } }] });
  }

  async fetchDailyMetrics(remoteId: string, from: string, to: string): Promise<DailyMetric[]> {
    if (!/^customers\/\d+\/campaigns\/\d+$/.test(remoteId) || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new ProviderApiError("Invalid metrics request", 422, null, false);
    const r = await this.call<{ results?: { segments: { date: string }; metrics: { impressions?: string; clicks?: string; costMicros?: string; conversions?: number } }[] }>("googleAds:search", {
      query: `SELECT segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM campaign WHERE campaign.resource_name = '${remoteId}' AND segments.date BETWEEN '${from}' AND '${to}'`,
    });
    return (r.results ?? []).map((x) => ({
      date: x.segments.date,
      impressions: Number(x.metrics.impressions ?? 0),
      reach: 0,
      clicks: Number(x.metrics.clicks ?? 0),
      spendPaise: Math.round(Number(x.metrics.costMicros ?? 0) / MICROS_PER_PAISE),
      conversions: Math.round(x.metrics.conversions ?? 0),
    }));
  }
}
