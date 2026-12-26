import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { RoleKey } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { UnauthorizedError, type Actor } from "@/server/permissions";
import { HttpError } from "@/server/security/api";

/**
 * Notifications service.
 * Own-data functions (list/count/mark/preferences) require only an authenticated actor and are always scoped to actor.userId.
 * createNotification / notifyRoles are internal producers; no permission check because callers are other services.
 * generateTaskReminders is for the job runner (no actor).
 */

type Tx = Prisma.TransactionClient | typeof db;

export type NewNotification = {
  userId: string;
  kind: string;
  title: string;
  body?: string | null;
  href?: string | null;
  dedupeKey?: string | null;
};

const safeHref = (href?: string | null) => (href && href.startsWith("/") && !href.startsWith("//") ? href : null);

/** Creates one notification; a repeated dedupeKey for the same user is a silent no-op. Returns true when created. */
export async function createNotification(n: NewNotification, tx: Tx = db): Promise<boolean> {
  const pref = await tx.notificationPreference.findUnique({ where: { userId_kind: { userId: n.userId, kind: n.kind } } });
  if (pref && !pref.inApp) return false;
  const res = await tx.notification.createMany({
    data: [{ userId: n.userId, kind: n.kind, title: n.title.slice(0, 160), body: n.body?.slice(0, 500) ?? null, href: safeHref(n.href), dedupeKey: n.dedupeKey ?? null }],
    skipDuplicates: true,
  });
  return res.count === 1;
}

/** Notifies every active member holding one of the roles. */
export async function notifyRoles(roles: RoleKey[], n: Omit<NewNotification, "userId">, tx: Tx = db): Promise<number> {
  const members = await tx.userMembership.findMany({
    where: { active: true, role: { in: roles }, user: { active: true } },
    select: { userId: true },
    distinct: ["userId"],
  });
  let created = 0;
  for (const m of members) if (await createNotification({ ...n, userId: m.userId }, tx)) created++;
  return created;
}

function requireUser(actor: Actor | null): asserts actor is Actor {
  if (!actor) throw new UnauthorizedError();
}

export async function listNotifications(actor: Actor | null, opts: { unreadOnly?: boolean; cursor?: string; limit?: number } = {}) {
  requireUser(actor);
  const limit = Math.min(Math.max(opts.limit ?? 30, 1), 50);
  const rows = await db.notification.findMany({
    where: { userId: actor.userId, ...(opts.unreadOnly ? { readAt: null } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
  });
  const items = rows.slice(0, limit);
  return { items, nextCursor: rows.length > limit ? items[items.length - 1]!.id : null };
}

export async function unreadCount(actor: Actor | null) {
  requireUser(actor);
  return db.notification.count({ where: { userId: actor.userId, readAt: null } });
}

export async function markRead(actor: Actor | null, ids: string[]) {
  requireUser(actor);
  const res = await db.notification.updateMany({ where: { userId: actor.userId, id: { in: ids.slice(0, 100) }, readAt: null }, data: { readAt: new Date() } });
  return res.count;
}

export async function markAllRead(actor: Actor | null) {
  requireUser(actor);
  const res = await db.notification.updateMany({ where: { userId: actor.userId, readAt: null }, data: { readAt: new Date() } });
  return res.count;
}

export async function getPreferences(actor: Actor | null) {
  requireUser(actor);
  return db.notificationPreference.findMany({ where: { userId: actor.userId }, orderBy: { kind: "asc" } });
}

export async function setPreference(actor: Actor | null, kind: string, prefs: { email?: boolean; inApp?: boolean }) {
  requireUser(actor);
  if (!/^[a-z0-9_.:-]{1,60}$/i.test(kind)) throw new HttpError(422, "validation_error", "Invalid notification kind");
  return db.notificationPreference.upsert({
    where: { userId_kind: { userId: actor.userId, kind } },
    create: { userId: actor.userId, kind, email: prefs.email ?? true, inApp: prefs.inApp ?? true },
    update: { ...(prefs.email !== undefined ? { email: prefs.email } : {}), ...(prefs.inApp !== undefined ? { inApp: prefs.inApp } : {}) },
  });
}

/**
 * Turns due, incomplete tasks into notifications. Idempotent: the dedupe key is task id + dueAt, so a re-run
 * (or an overlapping run) never notifies twice, and a rescheduled task notifies again for its new due time.
 */
export async function generateTaskReminders(now = new Date(), batchSize = 200) {
  let created = 0;
  let scanned = 0;
  for (;;) {
    const tasks = await db.task.findMany({
      where: { doneAt: null, dueAt: { lte: now }, OR: [{ reminderSentAt: null }, { reminderSentAt: { lt: db.task.fields.dueAt } }] },
      orderBy: { dueAt: "asc" },
      take: batchSize,
    });
    if (tasks.length === 0) break;
    const partnerUsers = new Set(
      (await db.partnerProfile.findMany({ where: { userId: { in: tasks.map((t) => t.assigneeId) } }, select: { userId: true } })).map((p) => p.userId),
    );
    for (const t of tasks) {
      scanned++;
      const href = t.leadId ? (partnerUsers.has(t.assigneeId) ? `/partner/leads/${t.leadId}` : `/admin/leads/${t.leadId}`) : partnerUsers.has(t.assigneeId) ? "/partner/tasks" : null;
      const ok = await createNotification({
        userId: t.assigneeId,
        kind: "task.due",
        title: "Follow-up due",
        body: t.title,
        href,
        dedupeKey: `task:${t.id}:${t.dueAt!.toISOString()}`,
      });
      if (ok) created++;
      await db.task.update({ where: { id: t.id }, data: { reminderSentAt: now } });
    }
    if (tasks.length < batchSize) break;
  }
  return { scanned, created };
}
