import "server-only";
import { randomBytes } from "node:crypto";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import type { Actor } from "@/server/permissions";
import { UnauthorizedError } from "@/server/permissions";
import { HttpError, conflict, notFound } from "@/server/security/api";
import { rateLimit } from "@/server/security/rate-limit";
import { notifyRoles } from "@/server/services/notifications";
import { getPartnerProject, requireApprovedPartner, type RequestCtx } from "@/server/services/partners";
import { parseSnapshot } from "@/features/partners/projects";
import { referralLinkCreateSchema, supportReplySchema, supportTicketSchema, taskCreateSchema } from "@/features/partners/schema";

/**
 * Partner workspace service: dashboard, tasks, referral links, support tickets.
 * Approved partners only. Tasks and tickets are scoped by actor.userId; referral links and lead lookups by actor.partnerId.
 */

const DAY = 86_400_000;

export async function getPartnerDashboard(actor: Actor | null) {
  const partnerId = await requireApprovedPartner(actor);
  const userId = actor!.userId;
  const now = new Date();
  const ownedLeads = { ownerPartnerId: partnerId, deletedAt: null } as const;
  const openTask = { assigneeId: userId, doneAt: null } as const;

  const [overdue, upcoming, visits, newLeads, byStatus, expiring, recent, unread, openDisputes] = await Promise.all([
    db.task.findMany({ where: { ...openTask, dueAt: { lt: now } }, orderBy: { dueAt: "asc" }, take: 10, select: { id: true, title: true, dueAt: true, leadId: true } }),
    db.task.findMany({ where: { ...openTask, dueAt: { gte: now, lt: new Date(now.getTime() + 7 * DAY) } }, orderBy: { dueAt: "asc" }, take: 10, select: { id: true, title: true, dueAt: true, leadId: true } }),
    db.siteVisit.findMany({
      where: { lead: ownedLeads, status: { in: ["REQUESTED", "SCHEDULED"] }, OR: [{ scheduledAt: null }, { scheduledAt: { gte: now } }] },
      orderBy: { scheduledAt: "asc" },
      take: 10,
      select: { id: true, status: true, scheduledAt: true, leadId: true, lead: { select: { name: true } } },
    }),
    db.lead.findMany({ where: { ...ownedLeads, status: "NEW" }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, name: true, createdAt: true } }),
    db.lead.groupBy({ by: ["status"], where: ownedLeads, _count: { _all: true } }),
    db.lead.findMany({
      where: { ...ownedLeads, status: { notIn: ["BOOKED", "LOST"] }, ownershipExpiresAt: { gt: now, lt: new Date(now.getTime() + 14 * DAY) } },
      orderBy: { ownershipExpiresAt: "asc" },
      take: 5,
      select: { id: true, name: true, ownershipExpiresAt: true },
    }),
    db.project.findMany({
      where: { status: "PUBLISHED", deletedAt: null, publishedVersionId: { not: null }, publishedAt: { gte: new Date(now.getTime() - 30 * DAY) } },
      orderBy: { publishedAt: "desc" },
      take: 5,
      select: { id: true, publishedAt: true, publishedVersion: { select: { snapshot: true } } },
    }),
    db.notification.count({ where: { userId, readAt: null } }),
    db.leadDispute.count({ where: { raisedByPartnerId: partnerId, status: "OPEN" } }),
  ]);

  return {
    overdue,
    upcoming,
    visits,
    newLeads,
    expiring,
    statusCounts: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])) as Record<string, number>,
    totalLeads: byStatus.reduce((n, s) => n + s._count._all, 0),
    announcements: recent.flatMap((r) => {
      const snap = parseSnapshot(r.publishedVersion?.snapshot);
      return snap ? [{ projectId: r.id, name: snap.name, city: snap.location.city, publishedAt: r.publishedAt }] : [];
    }),
    unread,
    openDisputes,
  };
}

/* ───────────────────────── tasks ───────────────────────── */

export async function listTasks(actor: Actor | null, opts: { filter?: "open" | "done" } = {}) {
  await requireApprovedPartner(actor);
  const now = Date.now();
  const tasks = await db.task.findMany({
    where: { assigneeId: actor!.userId, doneAt: opts.filter === "done" ? { not: null } : null },
    orderBy: opts.filter === "done" ? { doneAt: "desc" } : [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
    take: 200,
    select: { id: true, title: true, dueAt: true, doneAt: true, leadId: true, lead: { select: { name: true } } },
  });
  return tasks.map((t) => ({ ...t, overdue: !t.doneAt && !!t.dueAt && t.dueAt.getTime() < now }));
}

export async function createTask(actor: Actor | null, raw: unknown) {
  const partnerId = await requireApprovedPartner(actor);
  const input = taskCreateSchema.parse(raw);
  await rateLimit(`task-create:${partnerId}`, 200, 3600);
  if (input.leadId) {
    const lead = await db.lead.findFirst({ where: { id: input.leadId, ownerPartnerId: partnerId, deletedAt: null }, select: { id: true } });
    if (!lead) throw notFound("Lead");
  }
  return db.task.create({
    data: { assigneeId: actor!.userId, title: input.title, dueAt: input.dueAt ? new Date(input.dueAt) : null, leadId: input.leadId },
    select: { id: true, title: true, dueAt: true, doneAt: true, leadId: true },
  });
}

export async function setTaskDone(actor: Actor | null, id: string, done: boolean) {
  await requireApprovedPartner(actor);
  const res = await db.task.updateMany({ where: { id, assigneeId: actor!.userId }, data: { doneAt: done ? new Date() : null } });
  if (res.count === 0) throw notFound("Task");
}

export async function deleteTask(actor: Actor | null, id: string) {
  await requireApprovedPartner(actor);
  const res = await db.task.deleteMany({ where: { id, assigneeId: actor!.userId } });
  if (res.count === 0) throw notFound("Task");
}

/* ───────────────────────── referral links ───────────────────────── */

export async function listReferralLinks(actor: Actor | null) {
  const partnerId = await requireApprovedPartner(actor);
  const links = await db.referralLink.findMany({ where: { partnerId }, orderBy: { createdAt: "desc" }, take: 100 });
  const ids = [...new Set(links.flatMap((l) => (l.projectId ? [l.projectId] : [])))];
  const projects = ids.length ? await db.project.findMany({ where: { id: { in: ids } }, select: { id: true, publishedVersion: { select: { snapshot: true } } } }) : [];
  const names = new Map(projects.map((p) => [p.id, parseSnapshot(p.publishedVersion?.snapshot)?.name ?? "Project"]));
  return links.map((l) => ({
    id: l.id,
    token: l.token,
    projectId: l.projectId,
    projectName: l.projectId ? (names.get(l.projectId) ?? "Project") : null,
    campaign: ((l.utm as { campaign?: string } | null)?.campaign ?? "") || null,
    clicks: l.clicks,
    revokedAt: l.revokedAt,
    createdAt: l.createdAt,
  }));
}

export async function createReferralLink(actor: Actor | null, raw: unknown, ctx: RequestCtx = {}) {
  const partnerId = await requireApprovedPartner(actor);
  const input = referralLinkCreateSchema.parse(raw);
  await rateLimit(`referral-create:${partnerId}`, 30, 3600);
  if (input.projectId) await getPartnerProject(actor, input.projectId);
  if ((await db.referralLink.count({ where: { partnerId, revokedAt: null } })) >= 50) throw conflict("Active link limit reached. Revoke an unused link first.");
  const link = await db.referralLink.create({
    data: { partnerId, token: randomBytes(12).toString("base64url"), projectId: input.projectId, utm: { source: "partner", campaign: input.campaign || null } },
  });
  await audit({ actorId: actor!.userId, action: "partner.referral_create", resource: "referral_link", resourceId: link.id, requestId: ctx.requestId, ip: ctx.ip });
  return { id: link.id, token: link.token };
}

export async function revokeReferralLink(actor: Actor | null, id: string, ctx: RequestCtx = {}) {
  const partnerId = await requireApprovedPartner(actor);
  const res = await db.referralLink.updateMany({ where: { id, partnerId, revokedAt: null }, data: { revokedAt: new Date() } });
  if (res.count === 0) throw notFound("Referral link");
  await audit({ actorId: actor!.userId, action: "partner.referral_revoke", resource: "referral_link", resourceId: id, requestId: ctx.requestId, ip: ctx.ip });
}

/* ───────────────────────── support ───────────────────────── */

function requireUser(actor: Actor | null): asserts actor is Actor {
  if (!actor) throw new UnauthorizedError();
}

export async function listTickets(actor: Actor | null) {
  requireUser(actor);
  return db.supportTicket.findMany({ where: { userId: actor.userId }, orderBy: { updatedAt: "desc" }, take: 100, select: { id: true, subject: true, status: true, createdAt: true, updatedAt: true } });
}

export async function createTicket(actor: Actor | null, raw: unknown) {
  requireUser(actor);
  const input = supportTicketSchema.parse(raw);
  await rateLimit(`ticket-create:${actor.userId}`, 10, 3600);
  const t = await db.supportTicket.create({ data: { userId: actor.userId, subject: input.subject, body: input.body } });
  await notifyRoles(["SALES_MANAGER", "OPERATIONS_ADMIN", "SUPER_ADMIN"], { kind: "support.ticket", title: "New support ticket", body: input.subject, href: `/admin/support/${t.id}`, dedupeKey: `ticket:${t.id}:new` }).catch(() => 0);
  return { id: t.id };
}

export async function getTicket(actor: Actor | null, id: string) {
  requireUser(actor);
  const t = await db.supportTicket.findFirst({
    where: { id, userId: actor.userId },
    include: { replies: { orderBy: { createdAt: "asc" }, select: { id: true, authorId: true, body: true, createdAt: true } } },
  });
  if (!t) throw notFound("Ticket");
  return t;
}

export async function replyToTicket(actor: Actor | null, id: string, raw: unknown) {
  requireUser(actor);
  const input = supportReplySchema.parse(raw);
  await rateLimit(`ticket-reply:${actor.userId}`, 60, 3600);
  const t = await db.supportTicket.findFirst({ where: { id, userId: actor.userId }, select: { id: true, status: true } });
  if (!t) throw notFound("Ticket");
  if (t.status === "CLOSED") throw new HttpError(409, "conflict", "This ticket is closed. Open a new one.");
  await db.$transaction([
    db.supportReply.create({ data: { ticketId: id, authorId: actor.userId, body: input.body } }),
    db.supportTicket.update({ where: { id }, data: { status: "OPEN" } }),
  ]);
}
