import type { ProviderKey } from "@/features/marketing/constants";
import type {
  Capability,
  CampaignDraftRequest,
  Credential,
  DailyMetric,
  IntegrationStatus,
  MetaAdapter,
  MetaLeadDetails,
  OAuthResult,
  PublishRequest,
  WhatsAppAdapter,
  GoogleAdsAdapter,
  ProviderStatusSummary,
  WhatsAppTemplate,
} from "./provider";
import { ProviderApiError, TokenExpiredError } from "./provider";

/** In-memory adapters for tests only. They record every call and never touch the network. */
export class MockProvider {
  calls: { op: string; args: unknown }[] = [];
  statusValue: IntegrationStatus = "CONNECTED";
  reason: string | null = null;
  private failures: Error[] = [];
  private published = new Map<string, { remoteId: string; permalink: string | null }>();
  private sent = new Map<string, { remoteId: string }>();
  realPostsCreated = 0;
  messagesSent = 0;
  campaignsCreated = 0;
  campaignState = new Map<string, "ACTIVE" | "PAUSED">();
  metrics: DailyMetric[] = [];
  leads = new Map<string, MetaLeadDetails>();
  templates: WhatsAppTemplate[] = [{ name: "site_visit_invite", language: "en", status: "APPROVED", category: "MARKETING" }];

  constructor(public key: ProviderKey) {}

  failNext(err: Error) {
    this.failures.push(err);
  }
  private log(op: string, args: unknown) {
    this.calls.push({ op, args });
    const f = this.failures.shift();
    if (f) throw f;
  }

  async status(): Promise<ProviderStatusSummary> {
    return { provider: this.key, status: this.statusValue, reason: this.reason, missingEnv: [], lastCheckedAt: null, accounts: [] };
  }
  capabilities(): Capability[] {
    return ["social.instagram.publish", "social.facebook.publish", "ads.draft", "ads.control", "ads.metrics", "leads.webhook"];
  }

  readonly requiredScopes = [];
  buildAuthUrl(state: string) {
    return `https://mock.invalid/oauth?state=${state}`;
  }
  async completeOAuth(): Promise<OAuthResult> {
    return { accounts: [] };
  }
  async checkCredential() {
    return { ok: true, detail: "mock", expiresAt: null, missingScopes: [] };
  }
  async checkConnection() {
    return { ok: true, detail: "mock" };
  }

  async publishPost(req: PublishRequest) {
    this.log("publishPost", { channel: req.channel, key: req.idempotencyKey });
    const prior = this.published.get(req.idempotencyKey);
    if (prior) return prior;
    this.realPostsCreated += 1;
    const res = { remoteId: `mock-${req.channel.toLowerCase()}-${this.realPostsCreated}`, permalink: `https://mock.invalid/p/${this.realPostsCreated}` };
    this.published.set(req.idempotencyKey, res);
    return res;
  }

  async fetchLeadDetails(leadgenId: string): Promise<MetaLeadDetails> {
    this.log("fetchLeadDetails", { leadgenId });
    const l = this.leads.get(leadgenId);
    if (!l) throw new ProviderApiError("lead not found", 404, null, false);
    return l;
  }

  async createCampaignDraft(req: CampaignDraftRequest, _c?: Credential) {
    void _c;
    this.log("createCampaignDraft", { name: req.name });
    this.campaignsCreated += 1;
    const id = `mock-campaign-${this.campaignsCreated}`;
    this.campaignState.set(id, "PAUSED");
    return { remoteCampaignId: id, remoteIds: [id], summary: `Created PAUSED mock campaign ${id}` };
  }
  async setCampaignStatus(remoteId: string, state: "ACTIVE" | "PAUSED", _c?: Credential) {
    void _c;
    this.log("setCampaignStatus", { remoteId, state });
    this.campaignState.set(remoteId, state);
  }
  async fetchDailyMetrics(remoteId: string, from: string, to: string, _c?: Credential) {
    void _c;
    this.log("fetchDailyMetrics", { remoteId, from, to });
    return this.metrics;
  }

  async listTemplates() {
    return this.templates;
  }
  async sendTemplate(req: { toPhoneDigits: string; templateName: string; idempotencyKey: string }) {
    this.log("sendTemplate", { to: req.toPhoneDigits, template: req.templateName });
    const prior = this.sent.get(req.idempotencyKey);
    if (prior) return prior;
    this.messagesSent += 1;
    const res = { remoteId: `mock-wamid-${this.messagesSent}` };
    this.sent.set(req.idempotencyKey, res);
    return res;
  }

  static tokenExpired() {
    return new TokenExpiredError("mock token expired");
  }
}

export const mockMeta = () => new MockProvider("meta") as unknown as MetaAdapter & MockProvider;
export const mockWhatsApp = () => new MockProvider("whatsapp") as unknown as WhatsAppAdapter & MockProvider;
export const mockGoogleAds = () => new MockProvider("google_ads") as unknown as GoogleAdsAdapter & MockProvider;
