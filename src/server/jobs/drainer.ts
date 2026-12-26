import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { getJobHandler, handledTypes, scheduledJobs, type JobEvent } from "./registry";

import { HANDLER_TIMEOUT_MS, MAX_ATTEMPTS, STALE_LOCK_MS, backoffMs } from "./backoff";

export { HANDLER_TIMEOUT_MS, MAX_ATTEMPTS, STALE_LOCK_MS, backoffMs };

export type DrainResult = { claimed: number; succeeded: number; failed: number; dead: number; durationMs: number };
export type DrainOptions = { now?: Date; batchSize?: number; budgetMs?: number; concurrency?: number; types?: string[] };

type Claimed = JobEvent & { lockedAt: Date };

async function claim(now: Date, limit: number, types: string[]): Promise<Claimed[]> {
  if (types.length === 0) return [];
  const stale = new Date(now.getTime() - STALE_LOCK_MS);
  return db.$queryRaw<Claimed[]>`
    UPDATE outbox_events SET status = 'RUNNING'::"JobStatus", "lockedAt" = ${now}, attempts = attempts + 1
    WHERE id IN (
      SELECT id FROM outbox_events
      WHERE type = ANY(${types}::text[]) AND attempts < ${MAX_ATTEMPTS} AND (
        (status IN ('PENDING'::"JobStatus", 'FAILED'::"JobStatus") AND "nextRunAt" <= ${now})
        OR (status = 'RUNNING'::"JobStatus" AND "lockedAt" < ${stale})
      )
      ORDER BY "nextRunAt" ASC, "occurredAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, type, "resourceId", "actorId", payload, attempts, "occurredAt", "lockedAt"`;
}

/** Moves events whose lock went stale after their final allowed attempt into the dead-letter state. */
async function buryExhausted(now: Date) {
  const stale = new Date(now.getTime() - STALE_LOCK_MS);
  await db.$executeRaw`
    UPDATE outbox_events SET status = 'DEAD'::"JobStatus", "lockedAt" = NULL, "lastError" = COALESCE("lastError", 'Worker stopped before finishing')
    WHERE status = 'RUNNING'::"JobStatus" AND "lockedAt" < ${stale} AND attempts >= ${MAX_ATTEMPTS}`;
}

const safeMessage = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 500);

async function runOne(ev: Claimed, now: Date): Promise<"succeeded" | "failed" | "dead"> {
  let error: string | null = null;
  const handler = getJobHandler(ev.type);
  if (!handler) error = "No handler registered";
  else {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        handler(ev, { now }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Handler timed out")), HANDLER_TIMEOUT_MS);
        }),
      ]);
    } catch (e) {
      error = safeMessage(e);
    } finally {
      clearTimeout(timer);
    }
  }

  if (error === null) {
    await db.outboxEvent.updateMany({ where: { id: ev.id, status: "RUNNING", lockedAt: ev.lockedAt }, data: { status: "SUCCEEDED", lockedAt: null, lastError: null } });
    return "succeeded";
  }
  const dead = ev.attempts >= MAX_ATTEMPTS;
  await db.outboxEvent.updateMany({
    where: { id: ev.id, status: "RUNNING", lockedAt: ev.lockedAt },
    data: { status: dead ? "DEAD" : "FAILED", lockedAt: null, lastError: error, nextRunAt: new Date(Date.now() + backoffMs(ev.attempts)) },
  });
  return dead ? "dead" : "failed";
}

/**
 * Claims due events (row-locked with SKIP LOCKED, so concurrent drainers never share an event) and runs their handlers.
 * Stops when the queue is empty or the time budget is spent.
 */
export async function drain(opts: DrainOptions = {}): Promise<DrainResult> {
  const started = Date.now();
  const now = opts.now ?? new Date();
  const batchSize = Math.min(Math.max(opts.batchSize ?? 25, 1), 100);
  const budgetMs = opts.budgetMs ?? 40_000;
  const concurrency = Math.min(Math.max(opts.concurrency ?? 4, 1), 10);
  const types = opts.types ?? handledTypes();
  const out: DrainResult = { claimed: 0, succeeded: 0, failed: 0, dead: 0, durationMs: 0 };

  await buryExhausted(now);
  while (Date.now() - started < budgetMs) {
    const batch = await claim(now, batchSize, types);
    if (batch.length === 0) break;
    out.claimed += batch.length;
    for (let i = 0; i < batch.length; i += concurrency) {
      const results = await Promise.all(batch.slice(i, i + concurrency).map((ev) => runOne(ev, now)));
      for (const r of results) out[r]++;
    }
    if (batch.length < batchSize) break;
  }
  out.durationMs = Date.now() - started;
  return out;
}

/** Enqueues one event per scheduled job per interval bucket. Serialised so overlapping ticks cannot double-enqueue. */
export async function enqueueScheduled(now = new Date()): Promise<number> {
  const jobs = scheduledJobs();
  if (jobs.length === 0) return 0;
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('jobs:enqueue', 0))`;
    let created = 0;
    for (const job of jobs) {
      const bucket = Math.floor(now.getTime() / (job.everySeconds * 1000));
      const resourceId = `${job.type}:${bucket}`;
      const exists = await tx.outboxEvent.findFirst({ where: { type: job.type, resourceId }, select: { id: true } });
      if (exists) continue;
      await tx.outboxEvent.create({ data: { type: job.type, resourceId, payload: { bucket } as Prisma.InputJsonValue } });
      created++;
    }
    return created;
  });
}
