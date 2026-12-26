import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { PostStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, can, type Actor } from "@/server/permissions";
import { HttpError, conflict, notFound } from "@/server/security/api";
import { createNotification } from "@/server/services/notifications";
import { API_CHANNELS, CHANNEL_LABEL, MANUAL_CHANNELS, type PostChannel } from "@/features/marketing/constants";
import { detectStale, type StaleVerdict } from "@/features/marketing/facts";
import { EDITABLE_STATUSES, STALE_CANDIDATES, checkSchedule, type PostStatusValue } from "@/features/marketing/post-state";
import { cancelSchema, createPostSchema, manualConfirmSchema, rejectSchema, scheduleSchema, updatePostSchema } from "@/features/marketing/schema";
import { publishText } from "@/features/marketing/template";
import { waShareLink } from "@/features/marketing/whatsapp-links";
import { loadCurrentFacts, loadVersionFacts, publicAssetUrl, requireProvider, type Ctx } from "./marketing-shared";

const POST_INCLUDE = { creative: true, channels: { orderBy: { channel: "asc" as const } } } satisfies Prisma.SocialPostInclude;
type LoadedPost = Prisma.SocialPostGetPayload<{ include: typeof POST_INCLUDE }>;
type Tx = Prisma.TransactionClient;

const OPEN_ROW: PostStatus[] = ["DRAFT", "IN_REVIEW", "APPROVED", "SCHEDULED", "STALE", "FAILED"];

async function load(id: string, tx: Tx | typeof db = db): Promise<LoadedPost> {
  const p = await tx.socialPost.findUnique({ where: { id }, include: POST_INCLUDE });
  if (!p) throw notFound("Post");
  return p;
}

/** Compare-and-set on the post status so two concurrent actions cannot both win. */
async function move(tx: Tx, id: string, from: PostStatus[], to: PostStatus, data: Prisma.SocialPostUncheckedUpdateManyInput = {}) {
  const r = await tx.socialPost.updateMany({ where: { id, status: { in: from } }, data: { status: to, ...data } });
  if (r.count !== 1) throw conflict("The post changed while you were working. Reload and try again.");
}

const mirrorRows = (tx: Tx, postId: string, status: PostStatus, extra: Prisma.SocialPostChannelUncheckedUpdateManyInput = {}) =>
  tx.socialPostChannel.updateMany({ where: { postId, status: { in: OPEN_ROW } }, data: { status, ...extra } });

async function staleVerdictFor(creative: { projectId: string; projectVersionId: string }): Promise<StaleVerdict> {
  const used = await loadVersionFacts(creative.projectVersionId);
  if (!used) return { stale: true, reason: "The project version this post was created from is no longer available." };
  return detectStale(used, await loadCurrentFacts(creative.projectId));
}

async function markStale(tx: Tx | typeof db, postId: string, reason: string) {
  const r = await tx.socialPost.updateMany({ where: { id: postId, status: { in: STALE_CANDIDATES } }, data: { status: "STALE", staleReason: reason } });
  if (r.count === 1) await tx.socialPostChannel.updateMany({ where: { postId, status: { in: OPEN_ROW } }, data: { status: "STALE" } });
  return r.count === 1;
}

/** Re-checks every post that has not started publishing against the project's current published version. */
export async function refreshStalePosts(projectId?: string): Promise<{ checked: number; markedStale: number }> {
  const posts = await db.socialPost.findMany({
    where: { status: { in: STALE_CANDIDATES }, ...(projectId ? { creative: { projectId } } : {}) },
    select: { id: true, creative: { select: { projectId: true, projectVersionId: true } } },
    take: 1000,
  });
  const currentByProject = new Map<string, Awaited<ReturnType<typeof loadCurrentFacts>>>();
  const usedByVersion = new Map<string, Awaited<ReturnType<typeof loadVersionFacts>>>();
  let markedStale = 0;
  for (const p of posts) {
    const { projectId: pid, projectVersionId } = p.creative;
    if (!currentByProject.has(pid)) currentByProject.set(pid, await loadCurrentFacts(pid));
    const current = currentByProject.get(pid) ?? null;
    if (current && current.projectVersionId === projectVersionId) continue;
    if (!usedByVersion.has(projectVersionId)) usedByVersion.set(projectVersionId, await loadVersionFacts(projectVersionId));
    const used = usedByVersion.get(projectVersionId);
    const verdict: StaleVerdict = used ? detectStale(used, current) : { stale: true, reason: "The project version this post was created from is no longer available." };
    if (verdict.stale && (await markStale(db, p.id, verdict.reason))) markedStale++;
  }
  return { checked: posts.length, markedStale };
}

/** Call after a project is published, revised or archived so dependent posts are flagged immediately. */
export const markStaleForProject = (projectId: string) => refreshStalePosts(projectId);

/** Live gate used immediately before anything is published: a stale post is never sent. */
export async function assertNotStale(postId: string): Promise<void> {
  const post = await load(postId);
  if (post.status === "STALE" || post.staleReason) throw conflict(post.staleReason ?? "This post is stale.");
  const v = await staleVerdictFor(post.creative);
  if (v.stale) {
    await markStale(db, postId, v.reason);
    throw conflict(v.reason);
  }
}

export type PostActions = {
  canEdit: boolean;
  canSubmit: boolean;
  canApprove: boolean;
  approveBlockedReason: string | null;
  canReject: boolean;
  canSchedule: boolean;
  canReschedule: boolean;
  canCancel: boolean;
  canConfirmManual: boolean;
};

async function editedBy(postId: string, userId: string) {
  return (await db.auditLog.count({ where: { resource: "social_post", resourceId: postId, action: "marketing.post.edit", actorId: userId } })) > 0;
}

function actionsFor(post: LoadedPost, actor: Actor, hasEdited: boolean): PostActions {
  const draft = can(actor, "marketing:draft");
  const approve = can(actor, "marketing:approve");
  const published = post.channels.some((c) => c.status === "PUBLISHED" || c.status === "PUBLISHING");
  let approveBlockedReason: string | null = null;
  if (post.status === "IN_REVIEW") {
    if (!approve) approveBlockedReason = "Your role cannot approve marketing content.";
    else if (post.createdById === actor.userId) approveBlockedReason = "You drafted this post, so someone else must approve it.";
    else if (hasEdited) approveBlockedReason = "You edited this post, so someone else must approve it.";
  }
  return {
    canEdit: draft && EDITABLE_STATUSES.includes(post.status) && !published,
    canSubmit: draft && post.status === "DRAFT",
    canApprove: post.status === "IN_REVIEW" && approveBlockedReason === null,
    approveBlockedReason,
    canReject: post.status === "IN_REVIEW" && approve && post.createdById !== actor.userId,
    canSchedule: draft && (post.status === "APPROVED" || post.status === "FAILED"),
    canReschedule: draft && post.status === "SCHEDULED",
    canCancel: draft && ["DRAFT", "IN_REVIEW", "APPROVED", "SCHEDULED", "FAILED", "STALE"].includes(post.status) && !published,
    canConfirmManual: draft && (post.status === "APPROVED" || post.status === "SCHEDULED"),
  };
}

function viewOf(post: LoadedPost, projectName: string | null) {
  const c = post.creative;
  const text = publishText(c.caption, c.hashtags);
  return {
    id: post.id,
    status: post.status as PostStatusValue,
    scheduledAt: post.scheduledAt?.toISOString() ?? null,
    staleReason: post.staleReason,
    createdById: post.createdById,
    approvedById: post.approvedById,
    createdAt: post.createdAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
    projectName,
    creative: {
      id: c.id,
      projectId: c.projectId,
      projectVersionId: c.projectVersionId,
      format: c.format,
      caption: c.caption,
      hashtags: c.hashtags,
      landingUrl: c.landingUrl,
      altText: c.altText,
      storageKey: c.storageKey,
      assetUrl: c.storageKey ? `/api/uploads/${c.storageKey}` : null,
    },
    publishText: text,
    channels: post.channels.map((ch) => ({
      id: ch.id,
      channel: ch.channel as PostChannel,
      label: CHANNEL_LABEL[ch.channel] ?? ch.channel,
      status: ch.status as PostStatusValue,
      manual: ch.manual,
      manualConfirmedAt: ch.manualConfirmedAt?.toISOString() ?? null,
      manualConfirmedById: ch.manualConfirmedById,
      remoteId: ch.remoteId,
      permalink: ch.permalink,
      failureReason: ch.failureReason,
      attempts: ch.attempts,
      publishedAt: ch.publishedAt?.toISOString() ?? null,
      /** MANUAL rows were confirmed by a person; they are never API-verified. */
      source: ch.status === "PUBLISHED" ? (ch.manual ? ("MANUAL" as const) : ("API" as const)) : null,
    })),
  };
}
export type PostView = ReturnType<typeof viewOf>;

async function projectNames(versionIds: string[]): Promise<Map<string, string>> {
  const rows = await db.projectVersion.findMany({ where: { id: { in: versionIds } }, select: { id: true, snapshot: true } });
  return new Map(rows.map((r) => [r.id, String((r.snapshot as { name?: string } | null)?.name ?? "Project")]));
}

export async function createPost(actor: Actor | null, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "marketing:draft");
  const input = createPostSchema.parse(raw);
  const creative = await db.creative.findUnique({ where: { id: input.creativeId } });
  if (!creative) throw notFound("Creative");
  if (!creative.storageKey) throw new HttpError(422, "validation_error", "Invalid input", { creativeId: "Compose and export an image before creating a post." });
  const verdict = await staleVerdictFor(creative);
  if (verdict.stale) throw conflict(verdict.reason);
  const channels = [...new Set(input.channels)];
  const id = randomUUID();
  await db.$transaction(async (tx) => {
    await tx.socialPost.create({ data: { id, creativeId: creative.id, createdById: actor.userId, status: "DRAFT" } });
    await tx.socialPostChannel.createMany({
      data: channels.map((ch) => ({ postId: id, channel: ch, status: "DRAFT" as const, manual: MANUAL_CHANNELS.includes(ch), idempotencyKey: `publish:${id}:${ch}` })),
    });
    await audit({ actorId: actor.userId, action: "marketing.post.create", resource: "social_post", resourceId: id, meta: { channels }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return getPost(actor, id);
}

export async function updatePost(actor: Actor | null, id: string, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "marketing:draft");
  const patch = updatePostSchema.parse(raw);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM social_posts WHERE id = ${id} FOR UPDATE`;
    const post = await load(id, tx);
    if (!EDITABLE_STATUSES.includes(post.status)) throw conflict(`A ${post.status.toLowerCase()} post cannot be edited.`);
    if (post.channels.some((c) => c.status === "PUBLISHED" || c.status === "PUBLISHING")) throw conflict("This post is already published on a channel and can no longer be edited.");
    let creativeId = post.creativeId;
    const shared = (await tx.socialPost.count({ where: { creativeId, id: { not: id } } })) > 0;
    const { id: _old, createdAt: _c, ...copy } = post.creative;
    void _old;
    void _c;
    if (shared) {
      const clone = await tx.creative.create({ data: { ...copy, id: randomUUID(), caption: patch.caption ?? copy.caption, hashtags: patch.hashtags ?? copy.hashtags, altText: patch.altText ?? copy.altText } });
      creativeId = clone.id;
      await tx.socialPost.update({ where: { id }, data: { creativeId } });
    } else {
      await tx.creative.update({ where: { id: creativeId }, data: { ...(patch.caption !== undefined ? { caption: patch.caption } : {}), ...(patch.hashtags ? { hashtags: patch.hashtags } : {}), ...(patch.altText ? { altText: patch.altText } : {}) } });
    }
    // Any content edit voids earlier approval and schedule.
    if (post.status !== "DRAFT") {
      await tx.socialPost.update({ where: { id }, data: { status: "DRAFT", approvedById: null, scheduledAt: null, staleReason: null } });
      await mirrorRows(tx, id, "DRAFT", { failureReason: null });
    }
    await audit({ actorId: actor.userId, action: "marketing.post.edit", resource: "social_post", resourceId: id, meta: { fields: Object.keys(patch), previousStatus: post.status }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return getPost(actor, id);
}

export async function submitPost(actor: Actor | null, id: string, ctx: Ctx = {}) {
  authorize(actor, "marketing:draft");
  const post = await load(id);
  if (post.status !== "DRAFT") throw conflict("Only draft posts can be submitted for review.");
  const v = await staleVerdictFor(post.creative);
  if (v.stale) {
    await markStale(db, id, v.reason);
    throw conflict(v.reason);
  }
  await db.$transaction(async (tx) => {
    await move(tx, id, ["DRAFT"], "IN_REVIEW");
    await mirrorRows(tx, id, "IN_REVIEW");
    await audit({ actorId: actor.userId, action: "marketing.post.submit", resource: "social_post", resourceId: id, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return getPost(actor, id);
}

export async function approvePost(actor: Actor | null, id: string, ctx: Ctx = {}) {
  authorize(actor, "marketing:approve");
  const post = await load(id);
  if (post.status !== "IN_REVIEW") throw conflict("Only posts in review can be approved.");
  if (post.createdById === actor.userId) throw new HttpError(403, "forbidden", "You drafted this post, so someone else must approve it.");
  if (await editedBy(id, actor.userId)) throw new HttpError(403, "forbidden", "You edited this post, so someone else must approve it.");
  const v = await staleVerdictFor(post.creative);
  if (v.stale) {
    await markStale(db, id, v.reason);
    throw conflict(v.reason);
  }
  await db.$transaction(async (tx) => {
    await move(tx, id, ["IN_REVIEW"], "APPROVED", { approvedById: actor.userId });
    await mirrorRows(tx, id, "APPROVED");
    await audit({ actorId: actor.userId, action: "marketing.post.approve", resource: "social_post", resourceId: id, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  await createNotification({ userId: post.createdById, kind: "marketing.post.approved", title: "Your post was approved", href: `/admin/marketing/posts/${id}`, dedupeKey: `post:${id}:approved` });
  return getPost(actor, id);
}

export async function rejectPost(actor: Actor | null, id: string, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "marketing:approve");
  const { reason } = rejectSchema.parse(raw);
  const post = await load(id);
  if (post.status !== "IN_REVIEW") throw conflict("Only posts in review can be returned.");
  if (post.createdById === actor.userId) throw new HttpError(403, "forbidden", "You drafted this post; withdraw it by editing instead.");
  await db.$transaction(async (tx) => {
    await move(tx, id, ["IN_REVIEW"], "DRAFT");
    await mirrorRows(tx, id, "DRAFT");
    await audit({ actorId: actor.userId, action: "marketing.post.reject", resource: "social_post", resourceId: id, meta: { reason }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  await createNotification({ userId: post.createdById, kind: "marketing.post.rejected", title: "A post was returned to draft", body: reason, href: `/admin/marketing/posts/${id}`, dedupeKey: `post:${id}:rejected:${Date.now()}` });
  return getPost(actor, id);
}

async function ensureApiProviders(post: LoadedPost) {
  if (post.channels.some((c) => !c.manual && c.status !== "PUBLISHED")) await requireProvider("meta");
}

export async function schedulePost(actor: Actor | null, id: string, raw: unknown, ctx: Ctx = {}, now = new Date()) {
  authorize(actor, "marketing:draft");
  const { scheduledAt } = scheduleSchema.parse(raw);
  const post = await load(id);
  const at = new Date(scheduledAt);
  const check = checkSchedule({ at, now, status: post.status, staleReason: post.staleReason, reschedule: false });
  if (!check.ok) throw new HttpError(check.code === "past" || check.code === "invalid" ? 422 : 409, check.code === "past" || check.code === "invalid" ? "validation_error" : "conflict", check.message, check.code === "past" || check.code === "invalid" ? { scheduledAt: check.message } : undefined);
  await assertNotStale(id);
  await ensureApiProviders(post);
  await db.$transaction(async (tx) => {
    await move(tx, id, ["APPROVED", "FAILED"], "SCHEDULED", { scheduledAt: at });
    await tx.socialPostChannel.updateMany({ where: { postId: id, status: { in: ["APPROVED", "FAILED"] } }, data: { status: "SCHEDULED", failureReason: null } });
    await audit({ actorId: actor.userId, action: "marketing.post.schedule", resource: "social_post", resourceId: id, meta: { scheduledAt }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return getPost(actor, id);
}

export async function reschedulePost(actor: Actor | null, id: string, raw: unknown, ctx: Ctx = {}, now = new Date()) {
  authorize(actor, "marketing:draft");
  const { scheduledAt } = scheduleSchema.parse(raw);
  const post = await load(id);
  const at = new Date(scheduledAt);
  const check = checkSchedule({ at, now, status: post.status, staleReason: post.staleReason, reschedule: true });
  if (!check.ok) throw new HttpError(check.code === "past" || check.code === "invalid" ? 422 : 409, check.code === "past" || check.code === "invalid" ? "validation_error" : "conflict", check.message, check.code === "past" || check.code === "invalid" ? { scheduledAt: check.message } : undefined);
  await assertNotStale(id);
  await db.$transaction(async (tx) => {
    await move(tx, id, ["SCHEDULED"], "SCHEDULED", { scheduledAt: at });
    await audit({ actorId: actor.userId, action: "marketing.post.reschedule", resource: "social_post", resourceId: id, meta: { from: post.scheduledAt?.toISOString() ?? null, to: scheduledAt }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return getPost(actor, id);
}

export async function cancelPost(actor: Actor | null, id: string, raw: unknown = {}, ctx: Ctx = {}) {
  authorize(actor, "marketing:draft");
  const { reason } = cancelSchema.parse(raw);
  const post = await load(id);
  if (post.channels.some((c) => c.status === "PUBLISHED" || c.status === "PUBLISHING")) throw conflict("A post that is publishing or published cannot be cancelled.");
  await db.$transaction(async (tx) => {
    await move(tx, id, ["DRAFT", "IN_REVIEW", "APPROVED", "SCHEDULED", "FAILED", "STALE"], "CANCELLED", { scheduledAt: null });
    await tx.socialPostChannel.updateMany({ where: { postId: id, status: { in: OPEN_ROW } }, data: { status: "CANCELLED" } });
    await audit({ actorId: actor.userId, action: "marketing.post.cancel", resource: "social_post", resourceId: id, meta: { reason: reason ?? null }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return getPost(actor, id);
}

/** Records that a person posted the pack by hand. The row is marked MANUAL and carries no remote id or permalink. */
export async function confirmManualPost(actor: Actor | null, id: string, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "marketing:draft");
  const { channel } = manualConfirmSchema.parse(raw);
  await assertNotStale(id);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM social_posts WHERE id = ${id} FOR UPDATE`;
    const post = await load(id, tx);
    if (post.status !== "APPROVED" && post.status !== "SCHEDULED") throw conflict("Only approved posts can be confirmed as posted.");
    const row = post.channels.find((c) => c.channel === channel);
    if (!row || !row.manual) throw notFound("Manual channel");
    if (row.status === "PUBLISHED") throw conflict("This channel is already confirmed.");
    await tx.socialPostChannel.update({ where: { id: row.id }, data: { status: "PUBLISHED", manualConfirmedById: actor.userId, manualConfirmedAt: new Date(), publishedAt: new Date(), failureReason: null } });
    const rows = await tx.socialPostChannel.findMany({ where: { postId: id }, select: { status: true } });
    if (rows.every((r) => r.status === "PUBLISHED")) await tx.socialPost.update({ where: { id }, data: { status: "PUBLISHED" } });
    await audit({ actorId: actor.userId, action: "marketing.post.manual_confirm", resource: "social_post", resourceId: id, meta: { channel }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return getPost(actor, id);
}

export async function getPost(actor: Actor | null, id: string) {
  authorize(actor, "marketing:read");
  const post = await load(id);
  if ((STALE_CANDIDATES as PostStatus[]).includes(post.status)) {
    const v = await staleVerdictFor(post.creative);
    if (v.stale && (await markStale(db, id, v.reason))) return getPost(actor, id);
  }
  const names = await projectNames([post.creative.projectVersionId]);
  const view = viewOf(post, names.get(post.creative.projectVersionId) ?? null);
  const edited = await editedBy(id, actor.userId);
  const history = await db.auditLog.findMany({ where: { resource: "social_post", resourceId: id }, orderBy: { createdAt: "asc" }, select: { action: true, actorId: true, createdAt: true, meta: true }, take: 100 });
  const facts = await loadVersionFacts(post.creative.projectVersionId);
  return {
    ...view,
    actions: actionsFor(post, actor, edited),
    history: history.map((h) => ({ action: h.action, actorId: h.actorId, at: h.createdAt.toISOString(), meta: h.meta })),
    pack: {
      downloadUrl: view.creative.assetUrl,
      text: view.publishText,
      shareUrl: waShareLink(`${view.publishText}`),
      projectVersion: facts?.versionNumber ?? null,
      absoluteImageUrl: view.creative.storageKey ? publicAssetUrl(view.creative.storageKey) : null,
    },
  };
}

export type PostSummary = Omit<PostView, "creative" | "channels" | "publishText"> & {
  creative: Pick<PostView["creative"], "id" | "format" | "caption" | "altText" | "assetUrl" | "projectId">;
  channels: Pick<PostView["channels"][number], "channel" | "label" | "status" | "manual" | "source">[];
};

export async function listCalendar(actor: Actor | null, range: { from: Date; to: Date }) {
  authorize(actor, "marketing:read");
  await refreshStalePosts();
  const [scheduled, unscheduled] = await Promise.all([
    db.socialPost.findMany({ where: { scheduledAt: { gte: range.from, lt: range.to } }, include: POST_INCLUDE, orderBy: { scheduledAt: "asc" }, take: 500 }),
    db.socialPost.findMany({ where: { scheduledAt: null, status: { in: ["DRAFT", "IN_REVIEW", "APPROVED", "STALE", "FAILED"] } }, include: POST_INCLUDE, orderBy: { updatedAt: "desc" }, take: 100 }),
  ]);
  const names = await projectNames([...new Set([...scheduled, ...unscheduled].map((p) => p.creative.projectVersionId))]);
  const summarise = (p: LoadedPost): PostSummary => {
    const v = viewOf(p, names.get(p.creative.projectVersionId) ?? null);
    return {
      ...v,
      creative: { id: v.creative.id, format: v.creative.format, caption: v.creative.caption, altText: v.creative.altText, assetUrl: v.creative.assetUrl, projectId: v.creative.projectId },
      channels: v.channels.map((c) => ({ channel: c.channel, label: c.label, status: c.status, manual: c.manual, source: c.source })),
    };
  };
  return { scheduled: scheduled.map(summarise), unscheduled: unscheduled.map(summarise), apiChannels: API_CHANNELS };
}
