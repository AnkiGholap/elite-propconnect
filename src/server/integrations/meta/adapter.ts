import "server-only";
import type { Capability, Credential, CampaignDraftRequest, CampaignDraftResult, DailyMetric, MetaAdapter, MetaLeadDetails, OAuthResult, PublishRequest, PublishResult, StateReader } from "../provider";
import { ProviderApiError, missingEnv, summariseStatus } from "../provider";
import { encryptionConfigured } from "../crypto";
import { dbStateReader } from "../provider-store";
import { META_GRAPH_VERSION, decimalToMinor, graph } from "./graph";

export const META_REQUIRED_SCOPES = [
  { purpose: "Facebook Page publishing", scopes: ["pages_show_list", "pages_manage_posts", "pages_read_engagement"] },
  { purpose: "Instagram publishing", scopes: ["instagram_basic", "instagram_content_publish"] },
  { purpose: "Ads management (draft and paused creation, insights)", scopes: ["ads_management", "ads_read", "business_management"] },
  { purpose: "Lead form retrieval and webhooks", scopes: ["leads_retrieval", "pages_manage_metadata"] },
];
const ALL_SCOPES = META_REQUIRED_SCOPES.flatMap((s) => s.scopes);
const CORE_SCOPES = ["pages_show_list", "pages_manage_posts", "pages_read_engagement", "instagram_basic", "instagram_content_publish"];

const OBJECTIVE: Record<CampaignDraftRequest["objective"], { objective: string; goal: string }> = {
  LEADS: { objective: "OUTCOME_LEADS", goal: "LEAD_GENERATION" },
  TRAFFIC: { objective: "OUTCOME_TRAFFIC", goal: "LINK_CLICKS" },
  AWARENESS: { objective: "OUTCOME_AWARENESS", goal: "REACH" },
};

type Env = NodeJS.ProcessEnv;

export class MetaGraphAdapter implements MetaAdapter {
  readonly key = "meta" as const;
  readonly requiredScopes = META_REQUIRED_SCOPES;

  constructor(private env: Env = process.env, private reader: StateReader = dbStateReader) {}

  private get appId() {
    return this.env.META_APP_ID ?? "";
  }
  private get appSecret() {
    return this.env.META_APP_SECRET ?? "";
  }

  async status() {
    const missing = missingEnv(["META_APP_ID", "META_APP_SECRET"], this.env);
    if (!encryptionConfigured()) missing.push("ENCRYPTION_KEY");
    const [health, connections] = await Promise.all([this.reader.health("meta"), this.reader.connections("meta")]);
    return summariseStatus({ provider: "meta", missingEnv: missing, health, connections, needsAccount: true, requiredScopes: CORE_SCOPES });
  }

  capabilities(): Capability[] {
    const caps: Capability[] = ["social.instagram.publish", "social.facebook.publish"];
    if (this.env.META_AD_ACCOUNT_ID) caps.push("ads.draft", "ads.control", "ads.metrics");
    if (this.env.META_WEBHOOK_VERIFY_TOKEN) caps.push("leads.webhook");
    return caps;
  }

  buildAuthUrl(state: string, redirectUri: string): string {
    const u = new URL(`https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`);
    u.searchParams.set("client_id", this.appId);
    u.searchParams.set("redirect_uri", redirectUri);
    u.searchParams.set("state", state);
    u.searchParams.set("response_type", "code");
    u.searchParams.set("scope", ALL_SCOPES.join(","));
    return u.toString();
  }

  async completeOAuth(code: string, redirectUri: string): Promise<OAuthResult> {
    const short = await graph<{ access_token: string }>("oauth/access_token", {
      query: { client_id: this.appId, client_secret: this.appSecret, redirect_uri: redirectUri, code },
    });
    const long = await graph<{ access_token: string; expires_in?: number }>("oauth/access_token", {
      query: { grant_type: "fb_exchange_token", client_id: this.appId, client_secret: this.appSecret, fb_exchange_token: short.access_token },
    });
    const userToken = long.access_token;
    const debug = await this.debugToken(userToken);
    const me = await graph<{ id: string; name: string }>("me", { query: { fields: "id,name" }, token: userToken, appSecret: this.appSecret });
    const accounts: OAuthResult["accounts"] = [
      { channel: "FACEBOOK", externalId: `user:${me.id}`, label: `${me.name} (authorising user, ads)`, kind: "user", accessToken: userToken, expiresAt: debug.expiresAt, scopes: debug.scopes },
    ];
    const pages = await graph<{ data: { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username?: string } }[] }>("me/accounts", {
      query: { fields: "id,name,access_token,instagram_business_account{id,username}", limit: 50 },
      token: userToken,
      appSecret: this.appSecret,
    });
    for (const p of pages.data) {
      // Page tokens derived from a long-lived user token do not expire.
      accounts.push({ channel: "FACEBOOK", externalId: p.id, label: p.name, kind: "page", accessToken: p.access_token, expiresAt: null, scopes: debug.scopes });
      if (p.instagram_business_account) {
        accounts.push({
          channel: "INSTAGRAM",
          externalId: p.instagram_business_account.id,
          label: `@${p.instagram_business_account.username ?? p.instagram_business_account.id} via ${p.name}`,
          kind: "instagram",
          accessToken: p.access_token,
          expiresAt: null,
          scopes: debug.scopes,
        });
      }
    }
    return { accounts };
  }

  private async debugToken(token: string): Promise<{ valid: boolean; expiresAt: Date | null; scopes: string[] }> {
    const res = await graph<{ data: { is_valid: boolean; expires_at?: number; data_access_expires_at?: number; scopes?: string[] } }>("debug_token", {
      query: { input_token: token },
      token: `${this.appId}|${this.appSecret}`,
    });
    const exp = res.data.expires_at ?? 0;
    return { valid: res.data.is_valid, expiresAt: exp > 0 ? new Date(exp * 1000) : null, scopes: res.data.scopes ?? [] };
  }

  async checkCredential(credential: Credential) {
    try {
      const d = await this.debugToken(credential.accessToken);
      const missing = CORE_SCOPES.filter((s) => !d.scopes.includes(s));
      return { ok: d.valid, detail: d.valid ? "Token is valid" : "Token is no longer valid", expiresAt: d.expiresAt, missingScopes: missing };
    } catch (e) {
      return { ok: false, detail: e instanceof Error ? e.message : "Check failed", expiresAt: null, missingScopes: [] };
    }
  }

  async publishPost(req: PublishRequest): Promise<PublishResult> {
    const { credential: c } = req;
    const common = { token: c.accessToken, appSecret: this.appSecret };
    if (!/^https:\/\//.test(req.imageUrl)) throw new ProviderApiError("The image must be served from a public HTTPS URL. Set APP_URL to the public HTTPS site address.", 422, null, false);
    if (req.channel === "FACEBOOK") {
      const res = await graph<{ id: string; post_id?: string }>(`${c.externalId}/photos`, { method: "POST", form: { url: req.imageUrl, caption: req.caption, published: true }, ...common });
      const remoteId = res.post_id ?? res.id;
      const permalink = await graph<{ permalink_url?: string }>(remoteId, { query: { fields: "permalink_url" }, ...common }).then((r) => r.permalink_url ?? null).catch(() => null);
      return { remoteId, permalink };
    }
    let containerId = req.resume?.containerId;
    if (!containerId) {
      const container = await graph<{ id: string }>(`${c.externalId}/media`, {
        method: "POST",
        form: req.asStory ? { image_url: req.imageUrl, media_type: "STORIES" } : { image_url: req.imageUrl, caption: req.caption },
        ...common,
      });
      containerId = container.id;
      await req.onCheckpoint?.({ containerId });
    }
    await this.waitForContainer(containerId, common);
    const published = await graph<{ id: string }>(`${c.externalId}/media_publish`, { method: "POST", form: { creation_id: containerId }, ...common });
    const permalink = await graph<{ permalink?: string }>(published.id, { query: { fields: "permalink" }, ...common }).then((r) => r.permalink ?? null).catch(() => null);
    return { remoteId: published.id, permalink };
  }

  private async waitForContainer(id: string, common: { token: string; appSecret: string }) {
    for (let i = 0; i < 8; i++) {
      const s = await graph<{ status_code?: string }>(id, { query: { fields: "status_code" }, ...common });
      if (s.status_code === "FINISHED") return;
      if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new ProviderApiError(`Instagram could not process the media (${s.status_code}).`, 422, null, false);
      await new Promise((r) => setTimeout(r, 2500));
    }
    throw new ProviderApiError("Instagram is still processing the media. It will be retried.", 202, null, true);
  }

  private adAccount() {
    const id = this.env.META_AD_ACCOUNT_ID?.replace(/^act_/, "");
    if (!id || !/^\d+$/.test(id)) throw new ProviderApiError("META_AD_ACCOUNT_ID is not configured", 422, null, false);
    return `act_${id}`;
  }

  async createCampaignDraft(req: CampaignDraftRequest, credential: Credential): Promise<CampaignDraftResult> {
    const acct = this.adAccount();
    const pageId = this.env.META_PAGE_ID;
    if (!pageId) throw new ProviderApiError("META_PAGE_ID is not configured; ads need the Page that publishes them.", 422, null, false);
    const leadForm = this.env.META_LEAD_FORM_ID;
    if (req.objective === "LEADS" && !leadForm) throw new ProviderApiError("A Meta instant form is required for lead campaigns. Set META_LEAD_FORM_ID.", 422, null, false);
    const common = { token: credential.accessToken, appSecret: this.appSecret };

    const account = await graph<{ currency: string }>(acct, { query: { fields: "currency" }, ...common });
    if (account.currency !== "INR") throw new ProviderApiError(`The ad account currency is ${account.currency}; INR is required.`, 422, null, false);

    const obj = OBJECTIVE[req.objective];
    const campaign = await graph<{ id: string }>(`${acct}/campaigns`, {
      method: "POST",
      form: {
        name: req.name,
        objective: obj.objective,
        status: "PAUSED",
        special_ad_categories: JSON.stringify(["HOUSING"]),
        spend_cap: req.spendCapPaise,
        is_adset_budget_sharing_enabled: false,
      },
      ...common,
    });
    const ids = [campaign.id];

    const cities = [];
    for (const l of req.locations) {
      const found = await graph<{ data: { key: string; name: string; region?: string }[] }>("search", {
        query: { type: "adgeolocation", location_types: JSON.stringify(["city"]), q: l.city, country_code: "IN", limit: 10 },
        ...common,
      });
      const match = found.data.find((c) => c.name.toLowerCase() === l.city.toLowerCase() && (c.region ?? "").toLowerCase() === l.state.toLowerCase()) ?? found.data.find((c) => c.name.toLowerCase() === l.city.toLowerCase());
      if (!match) throw new ProviderApiError(`Meta does not recognise the location ${l.city}, ${l.state}.`, 422, null, false);
      cities.push({ key: match.key, radius: l.radiusKm, distance_unit: "kilometer" });
    }

    const adset = await graph<{ id: string }>(`${acct}/adsets`, {
      method: "POST",
      form: {
        name: `${req.name} - ad set`,
        campaign_id: campaign.id,
        daily_budget: req.dailyBudgetPaise,
        billing_event: "IMPRESSIONS",
        optimization_goal: obj.goal,
        bid_strategy: "LOWEST_COST_WITHOUT_CAP",
        status: "PAUSED",
        targeting: JSON.stringify({ geo_locations: { cities } }),
        ...(req.objective === "LEADS" ? { destination_type: "ON_AD", promoted_object: JSON.stringify({ page_id: pageId }) } : req.objective === "TRAFFIC" ? { destination_type: "WEBSITE" } : {}),
        ...(req.startsAt ? { start_time: req.startsAt.toISOString() } : {}),
        ...(req.endsAt ? { end_time: req.endsAt.toISOString() } : {}),
      },
      ...common,
    });
    ids.push(adset.id);

    for (const [i, ad] of req.ads.entries()) {
      const cta =
        req.objective === "LEADS"
          ? { type: "SIGN_UP", value: { lead_gen_form_id: leadForm } }
          : { type: "LEARN_MORE", value: { link: req.destinationUrl } };
      const creative = await graph<{ id: string }>(`${acct}/adcreatives`, {
        method: "POST",
        form: {
          name: `${req.name} - creative ${i + 1}`,
          object_story_spec: JSON.stringify({
            page_id: pageId,
            link_data: { link: req.destinationUrl, message: ad.body, name: ad.headline, ...(ad.imageUrl ? { picture: ad.imageUrl } : {}), call_to_action: cta },
          }),
        },
        ...common,
      });
      const created = await graph<{ id: string }>(`${acct}/ads`, {
        method: "POST",
        form: { name: `${req.name} - ad ${i + 1}`, adset_id: adset.id, creative: JSON.stringify({ creative_id: creative.id }), status: "PAUSED" },
        ...common,
      });
      ids.push(created.id);
    }
    return { remoteCampaignId: campaign.id, remoteIds: ids, summary: `Created PAUSED Meta campaign ${campaign.id} with 1 ad set and ${req.ads.length} ad(s) (housing special ad category).` };
  }

  async setCampaignStatus(remoteId: string, state: "ACTIVE" | "PAUSED", credential: Credential): Promise<void> {
    await graph(remoteId, { method: "POST", form: { status: state }, token: credential.accessToken, appSecret: this.appSecret });
    if (state === "ACTIVE") {
      const adsets = await graph<{ data: { id: string }[] }>(`${remoteId}/adsets`, { query: { fields: "id", limit: 50 }, token: credential.accessToken, appSecret: this.appSecret });
      for (const s of adsets.data) await graph(s.id, { method: "POST", form: { status: "ACTIVE" }, token: credential.accessToken, appSecret: this.appSecret });
      const ads = await graph<{ data: { id: string }[] }>(`${remoteId}/ads`, { query: { fields: "id", limit: 100 }, token: credential.accessToken, appSecret: this.appSecret });
      for (const a of ads.data) await graph(a.id, { method: "POST", form: { status: "ACTIVE" }, token: credential.accessToken, appSecret: this.appSecret });
    }
  }

  async fetchDailyMetrics(remoteId: string, from: string, to: string, credential: Credential): Promise<DailyMetric[]> {
    const res = await graph<{ data: { date_start: string; impressions?: string; reach?: string; clicks?: string; spend?: string; actions?: { action_type: string; value: string }[] }[] }>(`${remoteId}/insights`, {
      query: { fields: "impressions,reach,clicks,spend,actions", time_range: JSON.stringify({ since: from, until: to }), time_increment: 1, limit: 100 },
      token: credential.accessToken,
      appSecret: this.appSecret,
    });
    return res.data.map((r) => ({
      date: r.date_start,
      impressions: Number(r.impressions ?? 0),
      reach: Number(r.reach ?? 0),
      clicks: Number(r.clicks ?? 0),
      spendPaise: decimalToMinor(r.spend),
      conversions: Number(r.actions?.find((a) => a.action_type === "lead")?.value ?? 0),
    }));
  }

  async fetchLeadDetails(leadgenId: string, pageAccessToken: string): Promise<MetaLeadDetails> {
    const r = await graph<{
      id: string;
      created_time?: string;
      form_id?: string;
      ad_id?: string;
      adset_id?: string;
      campaign_id?: string;
      field_data?: { name: string; values: string[] }[];
      custom_disclaimer_responses?: { checkbox_key: string; is_checked: string | boolean }[];
    }>(leadgenId, { query: { fields: "id,created_time,form_id,ad_id,adset_id,campaign_id,field_data,custom_disclaimer_responses" }, token: pageAccessToken, appSecret: this.appSecret });
    return {
      id: r.id,
      createdTime: r.created_time ?? null,
      formId: r.form_id ?? null,
      adId: r.ad_id ?? null,
      adsetId: r.adset_id ?? null,
      campaignId: r.campaign_id ?? null,
      fields: Object.fromEntries((r.field_data ?? []).map((f) => [f.name, f.values?.[0] ?? ""])),
      disclaimerResponses: (r.custom_disclaimer_responses ?? []).map((d) => ({ key: d.checkbox_key, checked: d.is_checked === true || d.is_checked === "1" || d.is_checked === "true" })),
    };
  }
}
