import "server-only";
import { db } from "@/server/db";
import { createNotification, notifyRoles } from "@/server/services/notifications";
import { getSettingValue } from "@/server/services/settings";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * Notifies the assignee (or the sales leads when unassigned) about leads still untouched past the first-contact SLA.
 * Idempotent: one notification per lead via dedupe keys, so re-runs and overlaps are harmless.
 */
export async function notifyLeadSlaBreaches(now = new Date(), batchSize = 200) {
  const slaHours = await getSettingValue("lead.slaHours");
  const cutoff = new Date(now.getTime() - slaHours * HOUR);
  const leads = await db.lead.findMany({
    where: {
      deletedAt: null,
      status: "NEW",
      firstContactedAt: null,
      createdAt: { gte: new Date(now.getTime() - 30 * DAY) },
      OR: [{ slaDueAt: { lte: now } }, { slaDueAt: null, createdAt: { lte: cutoff } }],
    },
    select: { id: true, name: true, assignedToId: true },
    orderBy: { createdAt: "asc" },
    take: batchSize,
  });
  let notified = 0;
  for (const l of leads) {
    const base = { kind: "lead.sla_breach", title: "Lead first-contact SLA breached", body: l.name, href: `/admin/leads/${l.id}`, dedupeKey: `lead:${l.id}:sla` };
    if (l.assignedToId) {
      if (await createNotification({ ...base, userId: l.assignedToId })) notified++;
    } else {
      notified += await notifyRoles(["SALES_MANAGER", "OPERATIONS_ADMIN"], base);
    }
  }
  return { scanned: leads.length, notified };
}

/** Removes expired operational rows. Every statement is bounded by a time cutoff, so re-runs are no-ops. */
export async function cleanupExpired(now = new Date()) {
  const dayAgo = new Date(now.getTime() - DAY);
  const [rateLimits, authLimits, sessions, verifications, idempotency, outbox, unhandled] = await Promise.all([
    db.rateLimit.deleteMany({ where: { windowStart: { lt: new Date(now.getTime() - 2 * DAY) } } }),
    db.authRateLimit.deleteMany({ where: { lastRequest: { lt: BigInt(dayAgo.getTime()) } } }),
    db.session.deleteMany({ where: { expiresAt: { lt: dayAgo } } }),
    db.verification.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.idempotencyKey.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 7 * DAY) } } }),
    db.outboxEvent.deleteMany({ where: { status: "SUCCEEDED", occurredAt: { lt: new Date(now.getTime() - 30 * DAY) } } }),
    db.outboxEvent.updateMany({
      where: { status: "PENDING", occurredAt: { lt: new Date(now.getTime() - 14 * DAY) } },
      data: { status: "SUCCEEDED", lastError: "Expired without a registered handler" },
    }),
  ]);
  return {
    rateLimits: rateLimits.count,
    authRateLimits: authLimits.count,
    sessions: sessions.count,
    verifications: verifications.count,
    idempotencyKeys: idempotency.count,
    outboxPurged: outbox.count,
    outboxExpired: unhandled.count,
  };
}
