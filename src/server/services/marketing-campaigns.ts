import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { CampaignStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, can, type Actor } from "@/server/permissions";
import { HttpError, conflict, notFound } from "@/server/security/api";
import { createNotification } from "@/server/services/notifications";
import { campaignInputSchema, validateCampaign, type CampaignInput, type Targeting } from "@/features/marketing/campaign-rules";
import { confirmActionSchema, rejectSchema } from "@/features/marketing/schema";
import { campaignUtmKey, withUtm } from "@/features/marketing/utm";
import { getProvider } from "@/server/integrations/provider-registry";
import { getCredential } from "@/server/integrations/provider-store";
import { ProviderApiError, TokenExpiredError, type Credential } from "@/server/integrations/provider";
import { flagActionRequired } from "./marketing-connections";
import { loadCurrentFacts, publicAssetUrl, requireProvider, siteOrigin, type Ctx } from "./marketing-shared";

type Tx = Prisma.TransactionClient;
const CAMPAIGN_INCLUDE = {
  adSets: { include: { ads: true } },
  changes: { orderBy: { createdAt: "desc" as const }, take: 100 },
} satisfies Prisma.CampaignInclude;
type Loaded = Prisma.CampaignGetPayload<{ include: typeof CAMPAIGN_INCLUDE }>;

const providerKey = (p: "META" | "GOOGLE") => (p === "META" ? ("meta" as const) : ("google_ads" as const));
const inr = (paise: number | bigint) => `INR ${(Number(paise) / 100).toLocaleString("en-IN")}`;

const targetingOf = (c: Loaded): Targeting & { projectVersionId?: string } => (c.adSets[0]?.targeting ?? { locations: [], languages: [], keywords: [] }) as Targeting & { projectVersionId?: string };

async function log(tx: Tx | typeof db, campaignId: string, actorId: string, summary: string) {
  await tx.campaignChange.create({ data: { campaignId, actorId, summary: summary.slice(0, 500) } });
}

async function loadCampaign(id: string, tx: Tx | typeof db = db): Promise<Loaded> {
  const c = await tx.campaign.findUnique({ where: { id }, include: CAMPAIGN_INCLUDE });
  if (!c) throw notFound("Campaign");
  return c;
}

async function move(tx: Tx, id: string, from: CampaignStatus[], to: CampaignStatus, data: Prisma.CampaignUncheckedUpdateManyInput = {}) {
  const r = await tx.campaign.updateMany({ where: { id, status: { in: from } }, data: { status: to, ...data } });
  if (r.count !== 1) throw conflict("The campaign changed while you were working. Reload and try again.");
}

async function spentPaise(id: string): Promise<number> {
  const a = await db.campaignMetric.aggregate({ where: { campaignId: id }, _sum: { spendPaise: true } });
  return Number(a._sum.spendPaise ?? 0);
}

async function credentialFor(platform: "META" | "GOOGLE"): Promise<{ credential: Credential; connectionId: string | null }> {
  if (platform === "GOOGLE") return { credential: { accessToken: "", externalId: process.env.GOOGLE_ADS_CUSTOMER_ID ?? "" }, connectionId: null };
  const c = await getCredential("FACEBOOK", { externalIdPrefix: "user:" });
  if (!c) throw new HttpError(409, "provider_unavailable", "No authorised Meta user is connected for ads. Reconnect Meta and approve the ads permissions.");
  return { credential: c.credential, connectionId: c.connectionId };
}

function actionsFor(c: Loaded, actor: Actor) {
  const draft = can(actor, "marketing:draft");
  const approve = can(actor, "marketing:approve");
  const activate = can(actor, "campaign:activate");
  const notCreator = c.createdById !== actor.userId;
  let activateBlockedReason: string | null = null;
  if (c.status === "APPROVED" || c.status === "PAUSED") {
    if (!activate) activateBlockedReason = "Your role cannot activate campaigns (campaign:activate is required).";
    else if (!notCreator) activateBlockedReason = "You created this campaign, so someone else must activate it.";
    else if (!c.remoteId) activateBlockedReason = "Create the paused draft on the provider first.";
  }
  return {
    canEdit: draft && c.status === "DRAFT" && !c.remoteId,
    canSubmit: draft && c.status === "DRAFT",
    canApprove: approve && c.status === "IN_REVIEW" && notCreator,
    approveBlockedReason: c.status === "IN_REVIEW" && approve && !notCreator ? "You created this campaign, so someone else must approve it." : null,
    canReturn: approve && c.status === "IN_REVIEW" && notCreator,
    canCreateProviderDraft: approve && c.status === "APPROVED" && !c.remoteId,
    canActivate: activateBlockedReason === null && (c.status === "APPROVED" || c.status === "PAUSED") && activate,
    activateBlockedReason,
    canPause: activate && c.status === "ACTIVE",
    canEnd: activate && (c.status === "ACTIVE" || c.status === "PAUSED"),
    canSync: approve && !!c.remoteId,
  };
}

function view(c: Loaded, actor: Actor, spent: number) {
  const t = targetingOf(c);
  return {
    id: c.id,
    platform: c.platform,
    name: c.name,
    objective: c.objective,
    projectId: c.projectId,
    status: c.status,
    /** Daily budget; the spend cap is the hard lifetime ceiling. Both in paise. */
    dailyBudgetPaise: Number(c.budgetPaise),
    spendCapPaise: Number(c.spendCapPaise),
    spentPaise: spent,
    currency: c.currency,
    startsAt: c.startsAt?.toISOString() ?? null,
    endsAt: c.endsAt?.toISOString() ?? null,
    landingUrl: c.landingUrl,
    remoteId: c.remoteId,
    createdById: c.createdById,
    approvedById: c.approvedById,
    createdAt: c.createdAt.toISOString(),
    targeting: { locations: t.locations, languages: t.languages ?? [], keywords: t.keywords ?? [] },
    projectVersionId: t.projectVersionId ?? null,
    ads: c.adSets.flatMap((s) => s.ads).map((a) => ({ id: a.id, headline: a.headline, body: a.body, creativeId: a.creativeId })),
    changes: c.changes.map((x) => ({ id: x.id, actorId: x.actorId, summary: x.summary, at: x.createdAt.toISOString() })),
    actions: actionsFor(c, actor),
  };
}
export type CampaignView = ReturnType<typeof view>;

async function checkInput(input: CampaignInput, now = new Date()) {
  const issues = validateCampaign(input, { siteOrigin: siteOrigin(), now });
  if (issues.length) throw new HttpError(422, "validation_error", "Invalid input", Object.fromEntries(issues.map((i) => [i.field, i.message])));
  const facts = await loadCurrentFacts(input.projectId);
  if (!facts) throw conflict("This project is not published, so it cannot be advertised.");
  if (input.ads.some((a) => a.creativeId)) {
    const ids = input.ads.map((a) => a.creativeId).filter((x): x is string => !!x);
    const found = await db.creative.count({ where: { id: { in: ids }, projectId: input.projectId } });
    if (found !== new Set(ids).size) throw new HttpError(422, "validation_error", "Invalid input", { ads: "An ad references a creative that does not belong to this project." });
  }
  return facts;
}

const tagged = (url: string, platform: "META" | "GOOGLE", campaignId: string) =>
  withUtm(url, { source: platform === "META" ? "meta" : "google", medium: platform === "META" ? "paid_social" : "cpc", campaign: campaignUtmKey(campaignId) });

export async function createCampaign(actor: Actor | null, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "marketing:draft");
  const input = campaignInputSchema.parse(raw);
  const facts = await checkInput(input);
  const id = randomUUID();
  await db.$transaction(async (tx) => {
    await tx.campaign.create({
      data: {
        id,
        platform: input.platform,
        name: input.name,
        objective: input.objective,
        projectId: input.projectId,
        budgetPaise: BigInt(input.dailyBudgetPaise),
        spendCapPaise: BigInt(input.spendCapPaise),
        currency: input.currency,
        startsAt: input.startsAt ? new Date(input.startsAt) : null,
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        landingUrl: tagged(input.destinationUrl, input.platform, id),
        createdById: actor.userId,
        adSets: {
          create: {
            name: `${input.name} - ad set`,
            targeting: { ...input.targeting, projectVersionId: facts.projectVersionId } as unknown as Prisma.InputJsonValue,
            ads: { create: input.ads.map((a) => ({ headline: a.headline, body: a.body, creativeId: a.creativeId })) },
          },
        },
      },
    });
    await log(tx, id, actor.userId, `Created draft: daily budget ${inr(input.dailyBudgetPaise)}, spend cap ${inr(input.spendCapPaise)}, ${input.ads.length} ad(s).`);
    await audit({ actorId: actor.userId, action: "marketing.campaign.create", resource: "campaign", resourceId: id, meta: { platform: input.platform }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return getCampaign(actor, id);
}

export async function updateCampaign(actor: Actor | null, id: string, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "marketing:draft");
  const input = campaignInputSchema.parse(raw);
  const facts = await checkInput(input);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM campaigns WHERE id = ${id} FOR UPDATE`;
    const c = await loadCampaign(id, tx);
    if (c.status !== "DRAFT" || c.remoteId) throw conflict("Only draft campaigns that are not on the provider can be edited.");
    const changed: string[] = [];
    if (c.name !== input.name) changed.push("name");
    if (Number(c.budgetPaise) !== input.dailyBudgetPaise) changed.push(`daily budget ${inr(c.budgetPaise)} to ${inr(input.dailyBudgetPaise)}`);
    if (Number(c.spendCapPaise) !== input.spendCapPaise) changed.push(`spend cap ${inr(c.spendCapPaise)} to ${inr(input.spendCapPaise)}`);
    if (c.objective !== input.objective) changed.push("objective");
    if (c.projectId !== input.projectId) changed.push("project");
    if (JSON.stringify(targetingOf(c).locations) !== JSON.stringify(input.targeting.locations)) changed.push("locations");
    if (JSON.stringify(targetingOf(c).keywords ?? []) !== JSON.stringify(input.targeting.keywords)) changed.push("keywords");
    if (JSON.stringify(c.adSets.flatMap((s) => s.ads).map((a) => [a.headline, a.body])) !== JSON.stringify(input.ads.map((a) => [a.headline, a.body]))) changed.push("ads");
    await tx.campaign.update({
      where: { id },
      data: {
        platform: input.platform,
        name: input.name,
        objective: input.objective,
        projectId: input.projectId,
        budgetPaise: BigInt(input.dailyBudgetPaise),
        spendCapPaise: BigInt(input.spendCapPaise),
        startsAt: input.startsAt ? new Date(input.startsAt) : null,
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        landingUrl: tagged(input.destinationUrl, input.platform, id),
      },
    });
    await tx.adSet.deleteMany({ where: { campaignId: id } });
    await tx.adSet.create({
      data: {
        campaignId: id,
        name: `${input.name} - ad set`,
        targeting: { ...input.targeting, projectVersionId: facts.projectVersionId } as unknown as Prisma.InputJsonValue,
        ads: { create: input.ads.map((a) => ({ headline: a.headline, body: a.body, creativeId: a.creativeId })) },
      },
    });
    await log(tx, id, actor.userId, changed.length ? `Edited: ${changed.join("; ")}.` : "Saved with no field changes.");
    await audit({ actorId: actor.userId, action: "marketing.campaign.edit", resource: "campaign", resourceId: id, meta: { changed }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return getCampaign(actor, id);
}

export async function listCampaigns(actor: Actor | null) {
  authorize(actor, "marketing:read");
  const rows = await db.campaign.findMany({ include: CAMPAIGN_INCLUDE, orderBy: { createdAt: "desc" }, take: 200 });
  const spend = await db.campaignMetric.groupBy({ by: ["campaignId"], where: { campaignId: { in: rows.map((r) => r.id) } }, _sum: { spendPaise: true } });
  const by = new Map(spend.map((s) => [s.campaignId, Number(s._sum.spendPaise ?? 0)]));
  return rows.map((r) => view(r, actor, by.get(r.id) ?? 0));
}

export async function getCampaign(actor: Actor | null, id: string) {
  authorize(actor, "marketing:read");
  const c = await loadCampaign(id);
  const metrics = await db.campaignMetric.findMany({ where: { campaignId: id }, orderBy: { date: "desc" }, take: 60 });
  const spent = metrics.length ? await spentPaise(id) : 0;
  const facts = c.projectId ? await loadCurrentFacts(c.projectId) : null;
  const usedVersion = targetingOf(c).projectVersionId ?? null;
  return {
    ...view(c, actor, spent),
    projectName: facts?.name ?? null,
    projectStale: !facts || (usedVersion !== null && facts.projectVersionId !== usedVersion),
    /** Provider-reported figures only; written by the metrics sync, never by hand. */
    metrics: metrics.map((m) => ({ date: m.date.toISOString().slice(0, 10), impressions: m.impressions, reach: m.reach, clicks: m.clicks, spendPaise: Number(m.spendPaise), conversions: m.conversions, syncedAt: m.syncedAt.toISOString() })),
    previews: c.adSets.flatMap((s) => s.ads).map((a) => ({ headline: a.headline, body: a.body, destination: c.landingUrl, imageUrl: null as string | null })),
  };
}

async function transition(actor: Actor, id: string, from: CampaignStatus[], to: CampaignStatus, summary: string, ctx: Ctx, data: Prisma.CampaignUncheckedUpdateManyInput = {}) {
  await db.$transaction(async (tx) => {
    await move(tx, id, from, to, data);
    await log(tx, id, actor.userId, summary);
    await audit({ actorId: actor.userId, action: `marketing.campaign.${to.toLowerCase()}`, resource: "campaign", resourceId: id, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
}

export async function submitCampaign(actor: Actor | null, id: string, ctx: Ctx = {}) {
  authorize(actor, "marketing:draft");
  const c = await loadCampaign(id);
  if (c.status !== "DRAFT") throw conflict("Only draft campaigns can be submitted.");
  const t = targetingOf(c);
  const issues = validateCampaign(
    {
      platform: c.platform,
      name: c.name,
      objective: c.objective as CampaignInput["objective"],
      projectId: c.projectId ?? "",
      destinationUrl: c.landingUrl,
      dailyBudgetPaise: Number(c.budgetPaise),
      spendCapPaise: Number(c.spendCapPaise),
      currency: "INR",
      startsAt: c.startsAt?.toISOString() ?? null,
      endsAt: c.endsAt?.toISOString() ?? null,
      targeting: { locations: t.locations, languages: t.languages ?? [], keywords: t.keywords ?? [] },
      ads: c.adSets.flatMap((s) => s.ads).map((a) => ({ headline: a.headline, body: a.body, creativeId: a.creativeId })),
    },
    { siteOrigin: siteOrigin(), now: new Date() },
  );
  if (issues.length) throw new HttpError(422, "validation_error", "Invalid input", Object.fromEntries(issues.map((i) => [i.field, i.message])));
  await transition(actor, id, ["DRAFT"], "IN_REVIEW", "Submitted for review.", ctx);
  return getCampaign(actor, id);
}

export async function approveCampaign(actor: Actor | null, id: string, ctx: Ctx = {}) {
  authorize(actor, "marketing:approve");
  const c = await loadCampaign(id);
  if (c.status !== "IN_REVIEW") throw conflict("Only campaigns in review can be approved.");
  if (c.createdById === actor.userId) throw new HttpError(403, "forbidden", "You created this campaign, so someone else must approve it.");
  await transition(actor, id, ["IN_REVIEW"], "APPROVED", "Approved.", ctx, { approvedById: actor.userId });
  await createNotification({ userId: c.createdById, kind: "marketing.campaign.approved", title: `Campaign "${c.name}" was approved`, href: `/admin/marketing/campaigns/${id}`, dedupeKey: `campaign:${id}:approved` });
  return getCampaign(actor, id);
}

export async function returnCampaign(actor: Actor | null, id: string, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "marketing:approve");
  const { reason } = rejectSchema.parse(raw);
  const c = await loadCampaign(id);
  if (c.status !== "IN_REVIEW") throw conflict("Only campaigns in review can be returned.");
  if (c.createdById === actor.userId) throw new HttpError(403, "forbidden", "You created this campaign; edit it instead.");
  await transition(actor, id, ["IN_REVIEW"], "DRAFT", `Returned to draft: ${reason}`, ctx);
  return getCampaign(actor, id);
}

/** Creates the campaign on the provider in a PAUSED/draft state. Never starts delivery. */
export async function createProviderDraft(actor: Actor | null, id: string, ctx: Ctx = {}) {
  authorize(actor, "marketing:approve");
  const c = await loadCampaign(id);
  if (c.status !== "APPROVED") throw conflict("Only approved campaigns can be created on the provider.");
  if (c.remoteId) throw conflict("This campaign already exists on the provider.");
  const adapter = await requireProvider(providerKey(c.platform));
  const facts = c.projectId ? await loadCurrentFacts(c.projectId) : null;
  const t = targetingOf(c);
  if (!facts || (t.projectVersionId && facts.projectVersionId !== t.projectVersionId)) throw conflict("The project changed after this campaign was approved. Create a new draft from the current version.");
  const { credential, connectionId } = await credentialFor(c.platform);
  const ads = c.adSets.flatMap((s) => s.ads);
  const creatives = await db.creative.findMany({ where: { id: { in: ads.map((a) => a.creativeId).filter((x): x is string => !!x) } }, select: { id: true, storageKey: true } });
  const keyOf = new Map(creatives.map((x) => [x.id, x.storageKey]));
  try {
    const res = await adapter.createCampaignDraft(
      {
        name: c.name,
        objective: c.objective as CampaignInput["objective"],
        dailyBudgetPaise: Number(c.budgetPaise),
        spendCapPaise: Number(c.spendCapPaise),
        startsAt: c.startsAt,
        endsAt: c.endsAt,
        destinationUrl: c.landingUrl,
        locations: t.locations,
        keywords: t.keywords ?? [],
        languages: t.languages ?? [],
        ads: ads.map((a) => ({ headline: a.headline, body: a.body, imageUrl: a.creativeId && keyOf.get(a.creativeId) ? publicAssetUrl(keyOf.get(a.creativeId)!) : null })),
      },
      credential,
    );
    await db.$transaction(async (tx) => {
      const r = await tx.campaign.updateMany({ where: { id, remoteId: null, status: "APPROVED" }, data: { remoteId: res.remoteCampaignId } });
      if (r.count !== 1) throw conflict("The campaign changed while the provider draft was being created.");
      await log(tx, id, actor.userId, res.summary);
      await audit({ actorId: actor.userId, action: "marketing.campaign.provider_draft", resource: "campaign", resourceId: id, meta: { remoteId: res.remoteCampaignId, ids: res.remoteIds }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    });
  } catch (e) {
    throw await mapProviderError(e, c.platform, connectionId);
  }
  return getCampaign(actor, id);
}

async function mapProviderError(e: unknown, platform: "META" | "GOOGLE", connectionId: string | null): Promise<unknown> {
  if (e instanceof TokenExpiredError) {
    await flagActionRequired(providerKey(platform), connectionId, "The access token expired or was revoked. Reconnect the account.");
    return new HttpError(409, "provider_unavailable", "ACTION_REQUIRED: the provider rejected the access token. Reconnect the account.");
  }
  if (e instanceof ProviderApiError) return new HttpError(e.retryable ? 502 : 422, "provider_error", e.message);
  return e;
}

/** Explicit, separate step that starts real spend. Requires campaign:activate, a user other than the creator, and a CONNECTED adapter. */
export async function activateCampaign(actor: Actor | null, id: string, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "campaign:activate");
  confirmActionSchema.parse(raw);
  const c = await loadCampaign(id);
  if (c.createdById === actor.userId) throw new HttpError(403, "forbidden", "You created this campaign, so someone else must activate it.");
  if (c.status !== "APPROVED" && c.status !== "PAUSED") throw conflict("Only approved or paused campaigns can be activated.");
  if (!c.remoteId) throw conflict("Create the paused draft on the provider before activating.");
  const adapter = await requireProvider(providerKey(c.platform));
  const facts = c.projectId ? await loadCurrentFacts(c.projectId) : null;
  const usedVersion = targetingOf(c).projectVersionId;
  if (!facts || (usedVersion && facts.projectVersionId !== usedVersion)) throw conflict("The project changed after this campaign was approved. It cannot be activated until it is reviewed again.");
  if ((await spentPaise(id)) >= Number(c.spendCapPaise)) throw conflict("The spend cap has been reached.");
  const { credential, connectionId } = await credentialFor(c.platform);
  try {
    await adapter.setCampaignStatus(c.remoteId, "ACTIVE", credential);
  } catch (e) {
    throw await mapProviderError(e, c.platform, connectionId);
  }
  await transition(actor, id, ["APPROVED", "PAUSED"], "ACTIVE", `Activated by ${actor.userId}. Real spend of up to ${inr(c.budgetPaise)} per day, capped at ${inr(c.spendCapPaise)}.`, ctx);
  return getCampaign(actor, id);
}

export async function pauseCampaign(actor: Actor | null, id: string, ctx: Ctx = {}) {
  authorize(actor, "campaign:activate");
  const c = await loadCampaign(id);
  if (c.status !== "ACTIVE") throw conflict("Only active campaigns can be paused.");
  if (!c.remoteId) throw conflict("This campaign has no provider campaign to pause.");
  const adapter = await requireProvider(providerKey(c.platform)).catch((e) => {
    if (e instanceof HttpError) throw new HttpError(409, "provider_unavailable", `${e.message} The campaign may still be delivering; pause it in the provider's console.`);
    throw e;
  });
  const { credential, connectionId } = await credentialFor(c.platform);
  try {
    await adapter.setCampaignStatus(c.remoteId, "PAUSED", credential);
  } catch (e) {
    throw await mapProviderError(e, c.platform, connectionId);
  }
  await transition(actor, id, ["ACTIVE"], "PAUSED", `Paused by ${actor.userId}.`, ctx);
  return getCampaign(actor, id);
}

export async function endCampaign(actor: Actor | null, id: string, ctx: Ctx = {}) {
  authorize(actor, "campaign:activate");
  const c = await loadCampaign(id);
  if (c.status === "ACTIVE") await pauseCampaign(actor, id, ctx);
  else if (c.status !== "PAUSED") throw conflict("Only active or paused campaigns can be ended.");
  await transition(actor, id, ["PAUSED"], "ENDED", `Ended by ${actor.userId}.`, ctx);
  return getCampaign(actor, id);
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Pulls provider-reported daily metrics (last 30 days) into CampaignMetric and enforces the spend cap. */
export async function syncCampaignMetrics(campaignId: string, now = new Date()): Promise<{ days: number; autoPaused: boolean }> {
  const c = await loadCampaign(campaignId);
  if (!c.remoteId || c.status === "DRAFT" || c.status === "IN_REVIEW") return { days: 0, autoPaused: false };
  const adapter = await requireProvider(providerKey(c.platform));
  const { credential, connectionId } = await credentialFor(c.platform);
  let rows;
  try {
    rows = await adapter.fetchDailyMetrics(c.remoteId, ymd(new Date(now.getTime() - 30 * 86_400_000)), ymd(now), credential);
  } catch (e) {
    throw await mapProviderError(e, c.platform, connectionId);
  }
  for (const r of rows) {
    const date = new Date(`${r.date}T00:00:00.000Z`);
    const data = { impressions: r.impressions, reach: r.reach, clicks: r.clicks, spendPaise: BigInt(r.spendPaise), conversions: r.conversions, syncedAt: now };
    await db.campaignMetric.upsert({ where: { campaignId_date: { campaignId, date } }, create: { campaignId, date, ...data }, update: data });
  }
  let autoPaused = false;
  if (c.status === "ACTIVE" && (await spentPaise(campaignId)) >= Number(c.spendCapPaise)) {
    try {
      await adapter.setCampaignStatus(c.remoteId, "PAUSED", credential);
      await db.$transaction(async (tx) => {
        await move(tx, campaignId, ["ACTIVE"], "PAUSED");
        await log(tx, campaignId, "system", `Auto-paused: reported spend reached the cap of ${inr(c.spendCapPaise)}.`);
      });
      autoPaused = true;
    } catch (e) {
      throw await mapProviderError(e, c.platform, connectionId);
    }
  }
  return { days: rows.length, autoPaused };
}

export async function syncCampaignMetricsAction(actor: Actor | null, id: string) {
  authorize(actor, "marketing:approve");
  const r = await syncCampaignMetrics(id);
  return { ...r, campaign: await getCampaign(actor, id) };
}

export async function syncAllCampaignMetrics(now = new Date()) {
  const rows = await db.campaign.findMany({ where: { status: { in: ["ACTIVE", "PAUSED"] }, remoteId: { not: null } }, select: { id: true } });
  const out = { synced: 0, failed: 0, autoPaused: 0 };
  for (const r of rows) {
    try {
      const s = await syncCampaignMetrics(r.id, now);
      out.synced++;
      if (s.autoPaused) out.autoPaused++;
    } catch {
      out.failed++;
    }
  }
  return out;
}

const QUALIFIED = new Set(["QUALIFIED", "SITE_VISIT", "NEGOTIATION", "BOOKED"]);

/** Provider-reported figures and CRM-attributed outcomes are returned side by side and never merged. */
export async function marketingReport(actor: Actor | null, range: { from: Date; to: Date }) {
  authorize(actor, "marketing:read");
  const campaigns = await db.campaign.findMany({ orderBy: { createdAt: "desc" }, take: 200, select: { id: true, name: true, platform: true, status: true, remoteId: true } });
  const sums = await db.campaignMetric.groupBy({
    by: ["campaignId"],
    where: { date: { gte: range.from, lt: range.to } },
    _sum: { impressions: true, reach: true, clicks: true, spendPaise: true, conversions: true },
    _max: { syncedAt: true },
  });
  const sumBy = new Map(sums.map((s) => [s.campaignId, s]));
  const keys = campaigns.map((c) => campaignUtmKey(c.id));
  const attributions = await db.marketingAttribution.findMany({
    where: { createdAt: { gte: range.from, lt: range.to }, OR: [{ campaignId: { in: campaigns.map((c) => c.id) } }, { utmCampaign: { in: keys } }, { utmCampaign: { startsWith: "post_" } }] },
    select: { leadId: true, campaignId: true, utmCampaign: true, utmSource: true },
  });
  const leads = await db.lead.findMany({ where: { id: { in: attributions.map((a) => a.leadId) }, deletedAt: null }, select: { id: true, status: true } });
  const statusBy = new Map(leads.map((l) => [l.id, l.status]));

  const crmFor = (match: (a: (typeof attributions)[number]) => boolean) => {
    const hit = attributions.filter((a) => statusBy.has(a.leadId) && match(a));
    return { leads: hit.length, qualified: hit.filter((a) => QUALIFIED.has(statusBy.get(a.leadId)!)).length, booked: hit.filter((a) => statusBy.get(a.leadId) === "BOOKED").length };
  };

  const paid = campaigns.map((c) => {
    const s = sumBy.get(c.id);
    const crm = crmFor((a) => a.campaignId === c.id || a.utmCampaign === campaignUtmKey(c.id));
    const spend = Number(s?._sum.spendPaise ?? 0);
    return {
      campaignId: c.id,
      name: c.name,
      platform: c.platform,
      status: c.status,
      providerReported: { impressions: s?._sum.impressions ?? 0, reach: s?._sum.reach ?? 0, clicks: s?._sum.clicks ?? 0, spendPaise: spend, conversions: s?._sum.conversions ?? 0, lastSyncedAt: s?._max.syncedAt?.toISOString() ?? null },
      crm,
      costPerCrmLeadPaise: crm.leads > 0 && spend > 0 ? Math.round(spend / crm.leads) : null,
    };
  });
  const organicSources = ["instagram", "facebook", "whatsapp"];
  const organic = organicSources.map((src) => ({ source: src, ...crmFor((a) => a.utmSource === src && (a.utmCampaign ?? "").startsWith("post_")) }));
  return {
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    paid,
    organic,
    notes: [
      "Provider-reported columns come from the ad platform and may count conversions differently from the CRM.",
      "CRM columns count leads in this platform whose attribution matches the campaign. The two are never added together.",
      "Organic rows count leads from tagged organic posts and are kept apart from paid campaigns.",
    ],
  };
}
