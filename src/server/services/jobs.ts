import "server-only";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, type Actor } from "@/server/permissions";
import { notFound } from "@/server/security/api";
import { drain, enqueueScheduled, type DrainResult } from "@/server/jobs/drainer";
import { handledTypes } from "@/server/jobs/registry";
import "@/server/jobs/bootstrap";
import type { RequestCtx } from "@/server/services/partners";

/**
 * Job service. runTick is the machine entry point (secured at the route by the job secret, no actor).
 * Staff functions require settings:manage: getJobStats / runTickAsStaff / retryDeadJob.
 */

export type TickResult = DrainResult & { enqueued: number };

export async function runTick(opts: { budgetMs?: number } = {}): Promise<TickResult> {
  const enqueued = await enqueueScheduled();
  const result = await drain({ budgetMs: opts.budgetMs });
  return { enqueued, ...result };
}

export async function getJobStats(actor: Actor | null) {
  authorize(actor, "settings:manage");
  const [groups, recent, oldest] = await Promise.all([
    db.outboxEvent.groupBy({ by: ["status"], _count: { _all: true } }),
    db.outboxEvent.findMany({
      where: { status: { in: ["FAILED", "DEAD"] } },
      orderBy: { occurredAt: "desc" },
      take: 20,
      select: { id: true, type: true, status: true, attempts: true, lastError: true, nextRunAt: true, occurredAt: true },
    }),
    db.outboxEvent.findFirst({ where: { status: { in: ["PENDING", "FAILED"] } }, orderBy: { nextRunAt: "asc" }, select: { nextRunAt: true } }),
  ]);
  const counts = { PENDING: 0, RUNNING: 0, SUCCEEDED: 0, FAILED: 0, DEAD: 0 };
  for (const g of groups) counts[g.status] = g._count._all;
  const handled = handledTypes();
  const unhandledPending = await db.outboxEvent.count({ where: { status: "PENDING", type: { notIn: handled } } });
  return { counts, recent, oldestDueAt: oldest?.nextRunAt ?? null, unhandledPending };
}

export async function runTickAsStaff(actor: Actor | null, ctx: RequestCtx = {}) {
  authorize(actor, "settings:manage");
  const result = await runTick({ budgetMs: 20_000 });
  await audit({ actorId: actor.userId, action: "jobs.run_now", resource: "jobs", meta: { ...result }, requestId: ctx.requestId, ip: ctx.ip });
  return result;
}

/** Puts a dead or failed event back in the queue with a fresh attempt budget. */
export async function retryJob(actor: Actor | null, id: string, ctx: RequestCtx = {}) {
  authorize(actor, "settings:manage");
  const res = await db.outboxEvent.updateMany({ where: { id, status: { in: ["DEAD", "FAILED"] } }, data: { status: "PENDING", attempts: 0, nextRunAt: new Date(), lockedAt: null } });
  if (res.count === 0) throw notFound("Job");
  await audit({ actorId: actor.userId, action: "jobs.retry", resource: "outbox_event", resourceId: id, requestId: ctx.requestId, ip: ctx.ip });
  return { id };
}
