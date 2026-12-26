import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { createNotification } from "@/server/services/notifications";
import { derivePostStatus, type PostStatusValue } from "@/features/marketing/post-state";
import { publishText } from "@/features/marketing/template";
import { getProvider } from "@/server/integrations/provider-registry";
import { getCredential } from "@/server/integrations/provider-store";
import { ProviderApiError, ProviderUnavailableError, TokenExpiredError } from "@/server/integrations/provider";
import { flagActionRequired } from "./marketing-connections";
import { assertNotStale } from "./marketing-posts";
import { publicAssetUrl } from "./marketing-shared";

const MAX_ATTEMPTS = 5;
const INTERRUPTED_AFTER_MS = 15 * 60_000;

export type PublishOutcome = "published" | "stale" | "skipped" | "retry" | "failed";

type Checkpoint = { containerId?: string; remoteId?: string; permalink?: string | null };
const ckKey = (idempotencyKey: string) => `publish-state:${idempotencyKey}`;

async function readCheckpoint(key: string): Promise<Checkpoint> {
  const row = await db.idempotencyKey.findUnique({ where: { key: ckKey(key) } });
  return (row?.response as Checkpoint | null) ?? {};
}
async function writeCheckpoint(key: string, state: Checkpoint) {
  const data = { key: ckKey(key), response: state as Prisma.InputJsonValue };
  await db.idempotencyKey.upsert({ where: { key: data.key }, create: data, update: { response: data.response } });
}

async function syncPostStatus(postId: string) {
  const rows = await db.socialPostChannel.findMany({ where: { postId }, select: { status: true } });
  const next = derivePostStatus(rows.map((r) => ({ status: r.status as PostStatusValue })));
  await db.socialPost.updateMany({ where: { id: postId, status: { in: ["SCHEDULED", "PUBLISHING", "FAILED"] } }, data: { status: next } });
}

async function fail(rowId: string, postId: string, reason: string, notify: boolean) {
  await db.socialPostChannel.update({ where: { id: rowId }, data: { status: "FAILED", failureReason: reason.slice(0, 500) } });
  await syncPostStatus(postId);
  if (notify) {
    const post = await db.socialPost.findUnique({ where: { id: postId }, select: { createdById: true } });
    if (post) await createNotification({ userId: post.createdById, kind: "marketing.post.failed", title: "A scheduled post failed to publish", body: reason, href: `/admin/marketing/posts/${postId}`, dedupeKey: `post:${postId}:failed:${rowId}:${Date.now()}` });
  }
}

/**
 * Publishes one API channel row. Safe to call repeatedly: a claim on the row prevents concurrent runs, a checkpoint
 * resumes interrupted Instagram publishes, and a row that already carries a remote id is never sent again.
 */
export async function publishChannelRow(rowId: string, now = new Date()): Promise<PublishOutcome> {
  const row = await db.socialPostChannel.findUnique({ where: { id: rowId }, include: { post: { include: { creative: true } } } });
  if (!row || row.manual || row.status !== "SCHEDULED") return "skipped";
  if (row.remoteId) {
    await db.socialPostChannel.update({ where: { id: row.id }, data: { status: "PUBLISHED", publishedAt: row.publishedAt ?? now } });
    await syncPostStatus(row.postId);
    return "published";
  }
  if (!row.post.scheduledAt || row.post.scheduledAt > now || row.post.status !== "SCHEDULED") return "skipped";

  try {
    await assertNotStale(row.postId);
  } catch {
    return "stale";
  }

  const claimed = await db.socialPostChannel.updateMany({ where: { id: row.id, status: "SCHEDULED" }, data: { status: "PUBLISHING", attempts: { increment: 1 } } });
  if (claimed.count !== 1) return "skipped";
  await db.socialPost.updateMany({ where: { id: row.postId, status: "SCHEDULED" }, data: { status: "PUBLISHING" } });

  const channel = row.channel as "INSTAGRAM" | "FACEBOOK";
  const creative = row.post.creative;
  const attempts = row.attempts + 1;
  try {
    const checkpoint = await readCheckpoint(row.idempotencyKey);
    if (checkpoint.remoteId) {
      await markPublished(row.id, row.postId, { remoteId: checkpoint.remoteId, permalink: checkpoint.permalink ?? null });
      return "published";
    }
    if (!creative.storageKey) throw new ProviderApiError("The post has no exported image.", 422, null, false);
    const meta = getProvider("meta");
    const status = await meta.status();
    if (status.status !== "CONNECTED") throw new ProviderUnavailableError("meta", status.status, status.reason ?? "Meta is not connected.");
    const cred = await getCredential(channel);
    if (!cred) throw new ProviderUnavailableError("meta", "ACTION_REQUIRED", `No connected ${channel === "INSTAGRAM" ? "Instagram" : "Facebook"} account is available.`);

    const result = await meta.publishPost({
      channel,
      idempotencyKey: row.idempotencyKey,
      caption: publishText(creative.caption, creative.hashtags),
      imageUrl: publicAssetUrl(creative.storageKey),
      asStory: creative.format === "1080x1920" && channel === "INSTAGRAM",
      credential: cred.credential,
      resume: checkpoint.containerId ? { containerId: checkpoint.containerId } : undefined,
      onCheckpoint: (s) => writeCheckpoint(row.idempotencyKey, { ...checkpoint, containerId: s.containerId }),
    });
    await writeCheckpoint(row.idempotencyKey, { ...checkpoint, remoteId: result.remoteId, permalink: result.permalink });
    await markPublished(row.id, row.postId, result);
    return "published";
  } catch (e) {
    if (e instanceof TokenExpiredError) {
      await flagActionRequired("meta", null, "The Meta access token expired or was revoked. Reconnect the account.");
      await fail(row.id, row.postId, "ACTION_REQUIRED: the access token expired or was revoked. Reconnect Meta, then retry.", true);
      return "failed";
    }
    if (e instanceof ProviderUnavailableError) {
      await fail(row.id, row.postId, e.reason, true);
      return "failed";
    }
    const message = e instanceof Error ? e.message : "Publishing failed";
    if (e instanceof ProviderApiError && e.retryable && attempts < MAX_ATTEMPTS) {
      const backoffMs = Math.min(60, 2 ** attempts) * 60_000;
      await db.socialPostChannel.update({ where: { id: row.id }, data: { status: "SCHEDULED", failureReason: `Retrying after error: ${message}`.slice(0, 500) } });
      await db.socialPost.updateMany({ where: { id: row.postId, status: "PUBLISHING" }, data: { status: "SCHEDULED", scheduledAt: new Date(now.getTime() + backoffMs) } });
      return "retry";
    }
    await fail(row.id, row.postId, message, true);
    return "failed";
  }
}

async function markPublished(rowId: string, postId: string, result: { remoteId: string; permalink: string | null }) {
  await db.socialPostChannel.update({ where: { id: rowId }, data: { status: "PUBLISHED", remoteId: result.remoteId, permalink: result.permalink, publishedAt: new Date(), failureReason: null } });
  await syncPostStatus(postId);
  await audit({ action: "marketing.post.published", resource: "social_post", resourceId: postId, meta: { channelRowId: rowId, remoteId: result.remoteId } });
}

export type DueRunSummary = { due: number; published: number; failed: number; retried: number; stale: number; recovered: number };

/** Job body: publish every due row, then recover rows left in PUBLISHING by an interrupted run. */
export async function runDuePublishing(now = new Date(), limit = 25): Promise<DueRunSummary> {
  const summary: DueRunSummary = { due: 0, published: 0, failed: 0, retried: 0, stale: 0, recovered: 0 };

  const interrupted = await db.socialPostChannel.findMany({
    where: { status: "PUBLISHING", manual: false, post: { updatedAt: { lt: new Date(now.getTime() - INTERRUPTED_AFTER_MS) } } },
    select: { id: true, postId: true, idempotencyKey: true },
    take: limit,
  });
  for (const r of interrupted) {
    const ck = await readCheckpoint(r.idempotencyKey);
    if (ck.remoteId || ck.containerId) {
      await db.socialPostChannel.update({ where: { id: r.id }, data: { status: "SCHEDULED" } });
      await db.socialPost.updateMany({ where: { id: r.postId, status: "PUBLISHING" }, data: { status: "SCHEDULED", scheduledAt: now } });
      summary.recovered++;
    } else {
      await fail(r.id, r.postId, "Publishing was interrupted and the outcome is unknown. Check the channel before retrying to avoid a duplicate.", true);
    }
  }

  const due = await db.socialPostChannel.findMany({
    where: { status: "SCHEDULED", manual: false, post: { status: "SCHEDULED", scheduledAt: { lte: now } } },
    select: { id: true },
    orderBy: { post: { scheduledAt: "asc" } },
    take: limit,
  });
  summary.due = due.length;
  for (const r of due) {
    const o = await publishChannelRow(r.id, now);
    if (o === "published") summary.published++;
    else if (o === "failed") summary.failed++;
    else if (o === "retry") summary.retried++;
    else if (o === "stale") summary.stale++;
  }
  return summary;
}
