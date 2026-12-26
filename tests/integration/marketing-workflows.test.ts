import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup, createOrg, createProject, createUser, loadDb, phoneSeed, PREFIX, type Actor } from "./helpers/partner-fixtures";
import { ForbiddenError } from "@/server/permissions";
import { HttpError } from "@/server/security/api";

const STORAGE_DIR = mkdtempSync(path.join(tmpdir(), "epc-marketing-"));
process.env.STORAGE_LOCAL_DIR = STORAGE_DIR;
process.env.STORAGE_DRIVER = "local";
process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64");
process.env.META_APP_SECRET = `${PREFIX}-app-secret`;
process.env.REQUIRE_STAFF_MFA = "true";

type Db = Awaited<ReturnType<typeof loadDb>>;
let db: Db;
let posts: typeof import("@/server/services/marketing-posts");
let publish: typeof import("@/server/services/marketing-publish");
let campaigns: typeof import("@/server/services/marketing-campaigns");
let hooks: typeof import("@/server/services/marketing-webhooks");
let wa: typeof import("@/server/services/marketing-whatsapp");
let content: typeof import("@/server/services/marketing-content");
let store: typeof import("@/server/integrations/provider-store");
let registry: typeof import("@/server/integrations/provider-registry");
let mockMod: typeof import("@/server/integrations/provider-mock");
let provider: typeof import("@/server/integrations/provider");
let metaWebhook: typeof import("@/server/integrations/meta/webhook");
let siteUrl: () => string;
let hadMetaHealth = false;
let hadWhatsappHealth = false;

let meta: ReturnType<typeof import("@/server/integrations/provider-mock").mockMeta>;
let whatsapp: ReturnType<typeof import("@/server/integrations/provider-mock").mockWhatsApp>;
let google: ReturnType<typeof import("@/server/integrations/provider-mock").mockGoogleAds>;

let projectId: string;
let projectSlug: string;
let builderId: string;
let staffOrgId: string;
const users: Record<string, { id: string; actor: Actor }> = {};
const leadIds: string[] = [];
const createdPostIds: string[] = [];

const staffActor = (userId: string, role: "MARKETING_EDITOR" | "MARKETING_MANAGER"): Actor => ({ userId, roles: [role], builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: true });
async function mkStaff(tag: string, role: "MARKETING_EDITOR" | "MARKETING_MANAGER") {
  const u = await createUser(db, tag, [{ role, orgId: staffOrgId }]);
  users[tag] = { id: u.id, actor: staffActor(u.id, role) };
}

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(64)]);
let assetKey: string;

async function newPost(by: Actor, channels: ("INSTAGRAM" | "FACEBOOK" | "WHATSAPP_CHANNEL")[] = ["INSTAGRAM"]) {
  const facts = await (await import("@/server/services/marketing-shared")).loadCurrentFacts(projectId);
  const creative = await content.createCreative(by, {
    projectId,
    projectVersionId: facts!.projectVersionId,
    objective: "AWARENESS",
    locale: "en-IN",
    format: "1080x1350",
    caption: "Synthetic test caption for a published project.",
    hashtags: ["#TestHomes"],
    landingUrl: `${siteUrl()}/projects/${projectSlug}`,
    altText: "A synthetic test project",
    storageKey: assetKey,
  });
  const post = await posts.createPost(by, { creativeId: creative.id, channels });
  createdPostIds.push(post.id);
  return post;
}
async function approvedPost(channels: ("INSTAGRAM" | "FACEBOOK" | "WHATSAPP_CHANNEL")[] = ["INSTAGRAM"]) {
  const p = await newPost(users.drafter!.actor, channels);
  await posts.submitPost(users.drafter!.actor, p.id);
  await posts.approvePost(users.approver!.actor, p.id);
  return p.id;
}
const inOneHour = () => new Date(Date.now() + 3600_000).toISOString();

async function connectInstagram() {
  await store.saveSocialConnection({ channel: "INSTAGRAM", externalId: `${PREFIX}-ig`, label: `${PREFIX} ig`, accessToken: "tok-ig", expiresAt: null, scopes: [] });
}
async function publishNow(postId: string) {
  await db.socialPost.update({ where: { id: postId }, data: { scheduledAt: new Date(Date.now() - 60_000) } });
  return publish.runDuePublishing(new Date());
}

beforeAll(async () => {
  db = await loadDb();
  posts = await import("@/server/services/marketing-posts");
  publish = await import("@/server/services/marketing-publish");
  campaigns = await import("@/server/services/marketing-campaigns");
  hooks = await import("@/server/services/marketing-webhooks");
  wa = await import("@/server/services/marketing-whatsapp");
  content = await import("@/server/services/marketing-content");
  store = await import("@/server/integrations/provider-store");
  registry = await import("@/server/integrations/provider-registry");
  mockMod = await import("@/server/integrations/provider-mock");
  provider = await import("@/server/integrations/provider");
  metaWebhook = await import("@/server/integrations/meta/webhook");
  siteUrl = (await import("@/features/public/site")).siteUrl;

  hadMetaHealth = !!(await db.integrationConnection.findUnique({ where: { provider: "meta" } }));
  hadWhatsappHealth = !!(await db.integrationConnection.findUnique({ where: { provider: "whatsapp" } }));
  const { builder, org } = await createOrg(db);
  builderId = builder.id;
  staffOrgId = org.id;
  const proj = await createProject(db, builder.id, "seed-user", "PUBLISHED");
  projectId = proj.id;
  projectSlug = `${PREFIX}-azure`;
  await db.project.update({ where: { id: projectId }, data: { slug: projectSlug } });

  await mkStaff("drafter", "MARKETING_EDITOR");
  await mkStaff("approver", "MARKETING_MANAGER");
  await mkStaff("approver2", "MARKETING_MANAGER");
  await mkStaff("creator", "MARKETING_MANAGER");

  const { getStorage } = await import("@/server/storage");
  assetKey = (await getStorage().put({ bytes: PNG, mimeType: "image/png", prefix: "marketing-creatives", ext: "png", isPublic: true })).key;
});

beforeEach(() => {
  meta = mockMod.mockMeta();
  whatsapp = mockMod.mockWhatsApp();
  google = mockMod.mockGoogleAds();
  registry.setProviderOverridesForTests({ meta, whatsapp, google_ads: google });
});

afterAll(async () => {
  registry.clearProviderOverridesForTests();
  const userIds = Object.values(users).map((u) => u.id);
  const campaignIds = (await db.campaign.findMany({ where: { createdById: { in: userIds } }, select: { id: true } })).map((c) => c.id);
  await db.campaign.deleteMany({ where: { id: { in: campaignIds } } });
  await db.socialPost.deleteMany({ where: { id: { in: createdPostIds } } });
  await db.creative.deleteMany({ where: { createdById: { in: userIds } } });
  await db.socialConnection.deleteMany({ where: { OR: [{ externalId: { startsWith: PREFIX } }, { externalId: { startsWith: `user:${PREFIX}` } }] } });
  await db.idempotencyKey.deleteMany({ where: { OR: [{ key: { contains: PREFIX } }, ...createdPostIds.map((id) => ({ key: { contains: id } }))] } });
  await db.providerWebhookEvent.deleteMany({ where: { eventId: { contains: PREFIX } } });
  await db.marketingAttribution.deleteMany({ where: { leadId: { in: leadIds } } });
  await db.auditLog.deleteMany({ where: { resourceId: { in: [...createdPostIds, ...campaignIds, ...leadIds] } } });
  if (!hadMetaHealth) await db.integrationConnection.deleteMany({ where: { provider: "meta" } });
  if (!hadWhatsappHealth) await db.integrationConnection.deleteMany({ where: { provider: "whatsapp" } });
  await cleanup(db);
  await db.$disconnect();
  rmSync(STORAGE_DIR, { recursive: true, force: true });
});

describe("separation of duties on posts", () => {
  it("blocks the drafter from approving their own post and blocks roles without the permission", async () => {
    const p = await newPost(users.creator!.actor);
    await posts.submitPost(users.creator!.actor, p.id);
    await expect(posts.approvePost(users.creator!.actor, p.id)).rejects.toThrow(/someone else must approve/);
    const editorPost = await newPost(users.drafter!.actor);
    await posts.submitPost(users.drafter!.actor, editorPost.id);
    await expect(posts.approvePost(users.drafter!.actor, editorPost.id)).rejects.toBeInstanceOf(ForbiddenError);
    const reviewed = await posts.getPost(users.creator!.actor, p.id);
    expect(reviewed.actions.canApprove).toBe(false);
    expect(reviewed.actions.approveBlockedReason).toMatch(/drafted/);
    const approved = await posts.approvePost(users.approver!.actor, p.id);
    expect(approved.status).toBe("APPROVED");
    expect(approved.approvedById).toBe(users.approver!.id);
  });

  it("blocks an approver who edited the post", async () => {
    const p = await newPost(users.drafter!.actor);
    await posts.submitPost(users.drafter!.actor, p.id);
    await posts.updatePost(users.approver2!.actor, p.id, { caption: "Edited by the would-be approver." });
    await posts.submitPost(users.drafter!.actor, p.id);
    await expect(posts.approvePost(users.approver2!.actor, p.id)).rejects.toThrow(/edited/);
  });

  it("returns an approved post to draft when its content is edited", async () => {
    const id = await approvedPost();
    const edited = await posts.updatePost(users.drafter!.actor, id, { caption: "A changed caption for review." });
    expect(edited.status).toBe("DRAFT");
    expect(edited.approvedById).toBeNull();
  });
});

describe("scheduling rules", () => {
  it("refuses past times and unapproved posts", async () => {
    await connectInstagram();
    const draft = await newPost(users.drafter!.actor);
    await expect(posts.schedulePost(users.drafter!.actor, draft.id, { scheduledAt: inOneHour() })).rejects.toThrow(/approved/);
    const id = await approvedPost();
    await expect(posts.schedulePost(users.drafter!.actor, id, { scheduledAt: new Date(Date.now() - 3600_000).toISOString() })).rejects.toThrow(/future/);
    const s = await posts.schedulePost(users.drafter!.actor, id, { scheduledAt: inOneHour() });
    expect(s.status).toBe("SCHEDULED");
    await expect(posts.reschedulePost(users.drafter!.actor, id, { scheduledAt: new Date(Date.now() - 1000).toISOString() })).rejects.toThrow(/future/);
  });

  it("refuses to schedule API channels while the provider is disconnected, with the exact reason (409)", async () => {
    meta.statusValue = "NOT_CONFIGURED";
    meta.reason = "Missing environment variables: META_APP_ID, META_APP_SECRET.";
    const id = await approvedPost();
    const err = await posts.schedulePost(users.drafter!.actor, id, { scheduledAt: inOneHour() }).catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(409);
    expect(err.message).toContain("META_APP_ID");
  });
});

describe("stale content never publishes", () => {
  it("marks scheduled posts STALE when the project is republished, and the publisher refuses them", async () => {
    await connectInstagram();
    const id = await approvedPost();
    await posts.schedulePost(users.drafter!.actor, id, { scheduledAt: inOneHour() });

    const current = await db.project.findUniqueOrThrow({ where: { id: projectId }, include: { publishedVersion: true } });
    const snap = { ...(current.publishedVersion!.snapshot as Record<string, unknown>) };
    snap.configurations = [{ type: "APARTMENT", label: "2 BHK", bedrooms: 2, carpetAreaSqft: null, priceMinPaise: 12_000_000_00, priceMaxPaise: null }];
    const v2 = await db.projectVersion.create({ data: { projectId, number: 2, status: "PUBLISHED", snapshot: snap as object, createdById: users.approver!.id } });
    await db.project.update({ where: { id: projectId }, data: { publishedVersionId: v2.id } });

    const summary = await publishNow(id);
    expect(summary.published).toBe(0);
    expect(meta.realPostsCreated).toBe(0);
    const post = await posts.getPost(users.approver!.actor, id);
    expect(post.status).toBe("STALE");
    expect(post.staleReason).toMatch(/republished/);
    await expect(posts.schedulePost(users.drafter!.actor, id, { scheduledAt: inOneHour() })).rejects.toThrow();
    await expect(posts.submitPost(users.drafter!.actor, id)).rejects.toThrow();

    await db.project.update({ where: { id: projectId }, data: { publishedVersionId: current.publishedVersionId } });
    await db.projectVersion.delete({ where: { id: v2.id } });
  });

  it("flags drafts immediately through markStaleForProject", async () => {
    const p = await newPost(users.drafter!.actor);
    await db.project.update({ where: { id: projectId }, data: { status: "ARCHIVED" } });
    const r = await posts.markStaleForProject(projectId);
    await db.project.update({ where: { id: projectId }, data: { status: "PUBLISHED" } });
    expect(r.markedStale).toBeGreaterThan(0);
    expect((await posts.getPost(users.drafter!.actor, p.id)).status).toBe("STALE");
  });
});

describe("publishing is idempotent", () => {
  it("retries after a transient provider error without duplicating the post", async () => {
    await connectInstagram();
    const id = await approvedPost();
    await posts.schedulePost(users.drafter!.actor, id, { scheduledAt: inOneHour() });
    meta.failNext(new provider.ProviderApiError("temporary outage", 503, null, true));
    const first = await publishNow(id);
    expect(first.retried).toBe(1);
    expect(meta.realPostsCreated).toBe(0);

    const second = await publishNow(id);
    expect(second.published).toBe(1);
    expect(meta.realPostsCreated).toBe(1);
    const third = await publish.runDuePublishing(new Date());
    expect(third.published).toBe(0);
    expect(meta.realPostsCreated).toBe(1);

    const done = await posts.getPost(users.approver!.actor, id);
    expect(done.status).toBe("PUBLISHED");
    expect(done.channels[0]!.remoteId).toBe("mock-instagram-1");
    expect(done.channels[0]!.permalink).toBe("https://mock.invalid/p/1");
    expect(done.channels[0]!.source).toBe("API");
  });

  it("adopts the stored provider result when the database write was lost, without calling the provider again", async () => {
    await connectInstagram();
    const id = await approvedPost();
    await posts.schedulePost(users.drafter!.actor, id, { scheduledAt: inOneHour() });
    await publishNow(id);
    const row = await db.socialPostChannel.findFirstOrThrow({ where: { postId: id } });
    await db.socialPostChannel.update({ where: { id: row.id }, data: { status: "SCHEDULED", remoteId: null, permalink: null, publishedAt: null } });
    await db.socialPost.update({ where: { id }, data: { status: "SCHEDULED", scheduledAt: new Date(Date.now() - 1000) } });
    await publish.runDuePublishing(new Date());
    expect(meta.calls.filter((c) => c.op === "publishPost")).toHaveLength(1);
    expect((await posts.getPost(users.approver!.actor, id)).channels[0]!.remoteId).toBe("mock-instagram-1");
  });

  it("surfaces ACTION_REQUIRED and the reason when the token expired", async () => {
    await connectInstagram();
    const id = await approvedPost();
    await posts.schedulePost(users.drafter!.actor, id, { scheduledAt: inOneHour() });
    meta.failNext(new provider.TokenExpiredError());
    const r = await publishNow(id);
    expect(r.failed).toBe(1);
    const post = await posts.getPost(users.approver!.actor, id);
    expect(post.status).toBe("FAILED");
    expect(post.channels[0]!.failureReason).toMatch(/ACTION_REQUIRED/);
    expect(post.channels[0]!.remoteId).toBeNull();
    expect((await db.integrationConnection.findUniqueOrThrow({ where: { provider: "meta" } })).status).toBe("ACTION_REQUIRED");
  });

  it("records manual WhatsApp posting as MANUAL with no remote id", async () => {
    const id = await approvedPost(["WHATSAPP_CHANNEL"]);
    const done = await posts.confirmManualPost(users.drafter!.actor, id, { channel: "WHATSAPP_CHANNEL" });
    const ch = done.channels[0]!;
    expect(ch.source).toBe("MANUAL");
    expect(ch.manualConfirmedById).toBe(users.drafter!.id);
    expect(ch.remoteId).toBeNull();
    expect(ch.permalink).toBeNull();
    expect(done.status).toBe("PUBLISHED");
  });
});

describe("campaign activation", () => {
  const input = () => ({
    platform: "META",
    name: `${PREFIX} launch`,
    objective: "TRAFFIC",
    projectId,
    destinationUrl: `${siteUrl()}/projects/${projectSlug}`,
    dailyBudgetPaise: 500_000,
    spendCapPaise: 1_000_000,
    targeting: { locations: [{ city: "Pune", state: "Maharashtra", radiusKm: 30 }] },
    ads: [{ headline: "Azure Heights", body: "2 and 3 BHK homes" }],
  });

  it("requires a different user, an approved campaign with a provider draft, and a CONNECTED adapter", async () => {
    await store.saveSocialConnection({ channel: "FACEBOOK", externalId: `user:${PREFIX}`, label: `${PREFIX} ads user`, accessToken: "tok-user", expiresAt: null, scopes: [] });
    const created = await campaigns.createCampaign(users.creator!.actor, input());
    expect(created.status).toBe("DRAFT");
    expect(created.landingUrl).toContain(`utm_campaign=cmp_${created.id}`);
    await campaigns.submitCampaign(users.creator!.actor, created.id);
    await expect(campaigns.approveCampaign(users.creator!.actor, created.id)).rejects.toThrow(/someone else/);
    await campaigns.approveCampaign(users.approver!.actor, created.id);

    const draft = await campaigns.createProviderDraft(users.approver!.actor, created.id);
    expect(draft.status).toBe("APPROVED");
    expect(draft.remoteId).toBe("mock-campaign-1");
    expect(meta.campaignState.get("mock-campaign-1")).toBe("PAUSED");

    await expect(campaigns.activateCampaign(users.creator!.actor, created.id, { confirm: true })).rejects.toThrow(/someone else must activate/);
    await expect(campaigns.activateCampaign(users.approver!.actor, created.id, {})).rejects.toThrow();

    meta.statusValue = "ACTION_REQUIRED";
    meta.reason = "The access token for the ads user expired. Reconnect the account.";
    const blocked = await campaigns.activateCampaign(users.approver!.actor, created.id, { confirm: true }).catch((e) => e);
    expect(blocked).toBeInstanceOf(HttpError);
    expect(blocked.status).toBe(409);
    expect(blocked.message).toContain("expired");
    expect(meta.campaignState.get("mock-campaign-1")).toBe("PAUSED");
    expect((await campaigns.getCampaign(users.approver!.actor, created.id)).status).toBe("APPROVED");

    meta.statusValue = "CONNECTED";
    meta.reason = null;
    const active = await campaigns.activateCampaign(users.approver!.actor, created.id, { confirm: true });
    expect(active.status).toBe("ACTIVE");
    expect(meta.campaignState.get("mock-campaign-1")).toBe("ACTIVE");
    expect(active.changes.some((c) => /real spend/i.test(c.summary))).toBe(true);
  });

  it("fills metrics only from provider sync and auto-pauses at the spend cap", async () => {
    const c = await campaigns.createCampaign(users.creator!.actor, { ...input(), name: `${PREFIX} capped` });
    await campaigns.submitCampaign(users.creator!.actor, c.id);
    await campaigns.approveCampaign(users.approver!.actor, c.id);
    await campaigns.createProviderDraft(users.approver!.actor, c.id);
    await campaigns.activateCampaign(users.approver!.actor, c.id, { confirm: true });
    expect((await campaigns.getCampaign(users.approver!.actor, c.id)).metrics).toHaveLength(0);

    meta.metrics = [{ date: new Date().toISOString().slice(0, 10), impressions: 1000, reach: 800, clicks: 40, spendPaise: 1_000_000, conversions: 3 }];
    const res = await campaigns.syncCampaignMetrics(c.id);
    expect(res).toEqual({ days: 1, autoPaused: true });
    const after = await campaigns.getCampaign(users.approver!.actor, c.id);
    expect(after.status).toBe("PAUSED");
    expect(after.metrics[0]).toMatchObject({ impressions: 1000, spendPaise: 1_000_000 });
    await expect(campaigns.activateCampaign(users.approver!.actor, c.id, { confirm: true })).rejects.toThrow(/spend cap/);
  });

  it("rejects a destination outside the site and Meta radius outside the housing band", async () => {
    await expect(campaigns.createCampaign(users.creator!.actor, { ...input(), destinationUrl: "https://evil.example/x" })).rejects.toBeInstanceOf(HttpError);
    await expect(campaigns.createCampaign(users.creator!.actor, { ...input(), targeting: { locations: [{ city: "Pune", state: "MH", radiusKm: 5 }] } })).rejects.toBeInstanceOf(HttpError);
  });
});

function signedMetaBody(leadgenId: string, pageId: string, createdSecAgo = 5) {
  const t = Math.floor(Date.now() / 1000) - createdSecAgo;
  const raw = JSON.stringify({ object: "page", entry: [{ id: pageId, time: t, changes: [{ field: "leadgen", value: { leadgen_id: leadgenId, page_id: pageId, form_id: "form-1", created_time: t } }] }] });
  return { raw, sig: metaWebhook.signHubBody(raw, process.env.META_APP_SECRET!) };
}

describe("Meta lead webhook", () => {
  const pageId = `${PREFIX}-page`;
  beforeAll(async () => {
    await store.saveSocialConnection({ channel: "FACEBOOK", externalId: pageId, label: `${PREFIX} page`, accessToken: "tok-page", expiresAt: null, scopes: [] });
  });
  const leadDetails = (id: string, phone: string, consent: boolean) => ({
    id,
    createdTime: null,
    formId: "form-1",
    adId: null,
    adsetId: null,
    campaignId: null,
    fields: { full_name: `${PREFIX} Buyer`, phone_number: `+91${phone}` },
    disclaimerResponses: consent ? [{ key: "consent", checked: true }] : [],
  });
  const countLeads = (digits: string) => db.lead.count({ where: { contactKey: `91${digits}`, deletedAt: null } });

  it("rejects a bad signature and stores nothing", async () => {
    const { raw } = signedMetaBody(`${PREFIX}-bad`, pageId);
    const res = await hooks.handleMetaWebhook(raw, "sha256=" + "0".repeat(64));
    expect(res.status).toBe(401);
    expect(await db.providerWebhookEvent.count({ where: { eventId: `leadgen:${PREFIX}-bad` } })).toBe(0);
  });

  it("creates exactly one lead when the same event is delivered twice, even concurrently", async () => {
    const phone = phoneSeed();
    const lg = `${PREFIX}-lg-dup`;
    meta.leads.set(lg, leadDetails(lg, phone, true));
    const { raw, sig } = signedMetaBody(lg, pageId);
    const [a, b] = await Promise.all([hooks.handleMetaWebhook(raw, sig), hooks.handleMetaWebhook(raw, sig)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const again = await hooks.handleMetaWebhook(raw, sig);
    expect(again.body).toMatchObject({ duplicates: 1, processed: 0 });
    expect(await countLeads(phone)).toBe(1);
    expect(await db.providerWebhookEvent.count({ where: { eventId: `leadgen:${lg}` } })).toBe(1);
    const lead = await db.lead.findFirstOrThrow({ where: { contactKey: `91${phone}` } });
    leadIds.push(lead.id);
    expect(lead.source).toBe("META_LEAD_FORM");
    expect(await db.consentRecord.count({ where: { leadId: lead.id, type: "CONTACT", granted: true } })).toBe(1);
    expect(await db.marketingAttribution.count({ where: { leadId: lead.id } })).toBe(1);
  });

  it("flags a lead without consent evidence as consent unverified", async () => {
    const phone = phoneSeed();
    const lg = `${PREFIX}-lg-noconsent`;
    meta.leads.set(lg, leadDetails(lg, phone, false));
    const { raw, sig } = signedMetaBody(lg, pageId);
    await hooks.handleMetaWebhook(raw, sig);
    const lead = await db.lead.findFirstOrThrow({ where: { contactKey: `91${phone}` } });
    leadIds.push(lead.id);
    expect((lead.attribution as { consentUnverified?: boolean }).consentUnverified).toBe(true);
    expect(await db.consentRecord.count({ where: { leadId: lead.id } })).toBe(0);
    expect(await db.leadActivity.count({ where: { leadId: lead.id, kind: "consent_unverified" } })).toBe(1);
  });

  it("dedupes against an existing lead for the same phone", async () => {
    const phone = phoneSeed();
    const existing = await db.lead.create({ data: { name: `${PREFIX} Existing`, phone: `91${phone}`, contactKey: `91${phone}`, source: "WEBSITE" } });
    leadIds.push(existing.id);
    const lg = `${PREFIX}-lg-existing`;
    meta.leads.set(lg, leadDetails(lg, phone, true));
    const { raw, sig } = signedMetaBody(lg, pageId);
    await hooks.handleMetaWebhook(raw, sig);
    expect(await countLeads(phone)).toBe(1);
  });

  it("ignores events outside the replay window and keeps failed events replayable", async () => {
    const old = signedMetaBody(`${PREFIX}-lg-old`, pageId, 10 * 86_400);
    const res = await hooks.handleMetaWebhook(old.raw, old.sig);
    expect(res.body).toMatchObject({ ignored: 1, processed: 0 });

    const phone = phoneSeed();
    const lg = `${PREFIX}-lg-fail`;
    const { raw, sig } = signedMetaBody(lg, pageId);
    const failed = await hooks.handleMetaWebhook(raw, sig);
    expect(failed.body).toMatchObject({ failed: 1 });
    const ev = await db.providerWebhookEvent.findFirstOrThrow({ where: { eventId: `leadgen:${lg}` } });
    expect(ev.processedAt).toBeNull();
    expect(ev.error).toBeTruthy();

    meta.leads.set(lg, leadDetails(lg, phone, true));
    const replay = await hooks.replayWebhookEvent(users.approver!.actor, ev.id);
    expect(replay.outcome).toBe("processed");
    expect(await countLeads(phone)).toBe(1);
    leadIds.push((await db.lead.findFirstOrThrow({ where: { contactKey: `91${phone}` } })).id);
    await expect(hooks.replayWebhookEvent(users.approver!.actor, ev.id)).rejects.toThrow(/already processed/);
    await expect(hooks.replayWebhookEvent(users.drafter!.actor, ev.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("WhatsApp consent and opt-out", () => {
  async function leadWithPhone() {
    const phone = phoneSeed();
    const lead = await db.lead.create({ data: { name: `${PREFIX} WA`, phone: `91${phone}`, contactKey: `91${phone}`, source: "WEBSITE" } });
    leadIds.push(lead.id);
    return { lead, phone };
  }
  const send = (leadId: string, key: string) => wa.sendTemplateToLead(users.approver!.actor, { leadId, templateName: "site_visit_invite", language: "en", bodyParams: [], requestKey: `${PREFIX}-${key}` });
  const grant = (subjectKey: string, leadId: string, granted: boolean) =>
    db.consentRecord.create({ data: { leadId, subjectKey, type: "MARKETING_WHATSAPP", granted, textVersion: `${PREFIX}-v1`, source: "itest" } });

  it("refuses to send without a recorded opt-in", async () => {
    const { lead } = await leadWithPhone();
    const err = await send(lead.id, "noconsent").catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(409);
    expect(err.code).toBe("consent_required");
    expect(whatsapp.messagesSent).toBe(0);
  });

  it("sends once to an opted-in contact, deduplicates retries, and refuses a disconnected provider", async () => {
    const { lead } = await leadWithPhone();
    await grant(lead.contactKey, lead.id, true);
    whatsapp.statusValue = "CONFIGURED";
    whatsapp.reason = "Credentials are present. Run a connection check to verify them.";
    const blocked = await send(lead.id, "disconnected").catch((e) => e);
    expect(blocked.status).toBe(409);
    expect(blocked.message).toContain("connection check");
    whatsapp.statusValue = "CONNECTED";
    const first = await send(lead.id, "ok");
    expect(first.deduplicated).toBe(false);
    const again = await send(lead.id, "ok");
    expect(again.deduplicated).toBe(true);
    expect(whatsapp.messagesSent).toBe(1);
  });

  it("refuses unapproved templates", async () => {
    const { lead } = await leadWithPhone();
    await grant(lead.contactKey, lead.id, true);
    await expect(wa.sendTemplateToLead(users.approver!.actor, { leadId: lead.id, templateName: "not_approved", language: "en", requestKey: `${PREFIX}-tpl` })).rejects.toBeInstanceOf(HttpError);
    expect(whatsapp.messagesSent).toBe(0);
  });

  it("honours a STOP reply received through the webhook and refuses later sends", async () => {
    const { lead, phone } = await leadWithPhone();
    await grant(lead.contactKey, lead.id, true);
    await send(lead.id, "before-stop");
    const ts = String(Math.floor(Date.now() / 1000));
    const raw = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [{ id: "waba", changes: [{ field: "messages", value: { messages: [{ id: `${PREFIX}-wamid-${phone}`, from: `91${phone}`, timestamp: ts, type: "text", text: { body: "STOP" } }] } }] }],
    });
    const bad = await hooks.handleWhatsAppWebhook(raw, "sha256=" + "1".repeat(64));
    expect(bad.status).toBe(401);
    const res = await hooks.handleWhatsAppWebhook(raw, metaWebhook.signHubBody(raw, process.env.META_APP_SECRET!));
    expect(res.body).toMatchObject({ processed: 1 });
    const latest = await db.consentRecord.findFirstOrThrow({ where: { subjectKey: lead.contactKey, type: "MARKETING_WHATSAPP" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    expect(latest.granted).toBe(false);
    const err = await send(lead.id, "after-stop").catch((e) => e);
    expect(err.status).toBe(409);
    expect(err.code).toBe("opted_out");
    expect(whatsapp.messagesSent).toBe(1);
  });
});
