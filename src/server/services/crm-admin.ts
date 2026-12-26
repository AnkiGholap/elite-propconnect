import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, can, UnauthorizedError, type Actor } from "@/server/permissions";
import { HttpError, notFound } from "@/server/security/api";
import { rateLimit } from "@/server/security/rate-limit";
import { toSafeCsv } from "@/features/crm/csv";
import { LEAD_STATUSES, allowedTransitions } from "@/features/crm/status";
import { parseSnapshot } from "@/features/partners/projects";
import { assignLead, autoAssignLead, getLeadStaff, listDisputes } from "@/server/services/leads";
import { createNotification } from "@/server/services/notifications";
import type { RequestCtx } from "@/server/services/partners";

/**
 * Admin CRM read models and staff actions that the core lead service does not cover.
 * Lead visibility always goes through leadScope: lead:read:all sees everything, lead:read:assigned only the actor's own assignments.
 *   listLeadsAdmin / getLeadAdmin / listExecutives            lead:read:*
 *   createLeadTask / setTaskDone                              lead:write (assigned-only roles: own leads)
 *   bulkAssignLeads                                           lead:assign
 *   exportLeadsFiltered                                       lead:export (+ lead:read:all, reason required, audited)
 *   listDisputesAdmin                                         lead:dispute
 *   listTicketsStaff / getTicketStaff / replyTicketStaff / updateTicketStaff   support:manage
 */

export const PAGE_SIZE = 25;
const MAX_EXPORT_ROWS = 20_000;

export const leadFilterSchema = z.object({
  status: z.enum(LEAD_STATUSES).optional().catch(undefined),
  source: z.enum(["WEBSITE", "PARTNER", "META_LEAD_FORM", "GOOGLE_ADS", "WHATSAPP", "REFERRAL_LINK", "MANUAL", "IMPORT"]).optional().catch(undefined),
  assigneeId: z.string().min(1).max(40).optional().catch(undefined),
  partnerId: z.string().min(1).max(40).optional().catch(undefined),
  projectId: z.string().min(1).max(40).optional().catch(undefined),
  from: z.coerce.date().optional().catch(undefined),
  to: z.coerce.date().optional().catch(undefined),
  q: z.string().trim().max(80).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
});
export type LeadFilters = z.infer<typeof leadFilterSchema>;

export function parseLeadFilters(raw: Record<string, string | string[] | undefined>): LeadFilters {
  const flat: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(raw)) flat[k] = Array.isArray(v) ? v[0] : v || undefined;
  return leadFilterSchema.parse(flat);
}

export function leadScope(actor: Actor | null): Prisma.LeadWhereInput {
  if (!actor) throw new UnauthorizedError();
  if (can(actor, "lead:read:all")) {
    authorize(actor, "lead:read:all");
    return {};
  }
  authorize(actor, "lead:read:assigned");
  return { assignedToId: actor.userId };
}

function filterWhere(f: LeadFilters): Prisma.LeadWhereInput {
  const q = f.q?.trim();
  const digits = q?.replace(/\D/g, "");
  const to = f.to ? new Date(f.to.getTime() + 86_400_000 - 1) : undefined;
  return {
    deletedAt: null,
    ...(f.status ? { status: f.status } : {}),
    ...(f.source ? { source: f.source } : {}),
    ...(f.assigneeId ? (f.assigneeId === "unassigned" ? { assignedToId: null } : { assignedToId: f.assigneeId }) : {}),
    ...(f.partnerId ? { ownerPartnerId: f.partnerId } : {}),
    ...(f.projectId ? { interests: { some: { projectId: f.projectId } } } : {}),
    ...(f.from || to ? { createdAt: { ...(f.from ? { gte: f.from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            ...(digits && digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
          ],
        }
      : {}),
  };
}

const userNames = async (ids: (string | null | undefined)[]) => {
  const uniq = [...new Set(ids.filter((i): i is string => !!i))];
  if (uniq.length === 0) return new Map<string, string>();
  const rows = await db.user.findMany({ where: { id: { in: uniq } }, select: { id: true, name: true } });
  return new Map(rows.map((u) => [u.id, u.name]));
};

const projectName = (snapshot: unknown, draft: unknown) => parseSnapshot(snapshot)?.name ?? parseSnapshot(draft)?.name ?? "Project";

export async function listLeadsAdmin(actor: Actor | null, filters: LeadFilters) {
  const scope = leadScope(actor);
  const where: Prisma.LeadWhereInput = { AND: [scope, filterWhere(filters)] };
  const [total, rows] = await Promise.all([
    db.lead.count({ where }),
    db.lead.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (filters.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true, name: true, phone: true, email: true, status: true, source: true, score: true, assignedToId: true, createdAt: true, ownershipExpiresAt: true,
        ownerPartner: { select: { id: true, companyName: true } },
        _count: { select: { interests: true } },
      },
    }),
  ]);
  const names = await userNames(rows.map((r) => r.assignedToId));
  return {
    items: rows.map((r) => ({ ...r, assigneeName: r.assignedToId ? (names.get(r.assignedToId) ?? "Unknown user") : null })),
    total,
    page: filters.page,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

/** Option lists for the filter bar. Only what the actor may already see through their lead scope or permissions. */
export async function leadFilterOptions(actor: Actor | null) {
  leadScope(actor);
  const [executives, partners, projects] = await Promise.all([
    can(actor, "lead:read:all") ? listExecutivesUnchecked() : Promise.resolve([]),
    can(actor, "partner:read") ? db.partnerProfile.findMany({ where: { status: "APPROVED" }, select: { id: true, companyName: true }, orderBy: { companyName: "asc" }, take: 200 }) : Promise.resolve([]),
    can(actor, "project:read")
      ? db.project.findMany({ where: { deletedAt: null, status: "PUBLISHED" }, select: { id: true, draft: true, publishedVersion: { select: { snapshot: true } } }, take: 200 })
      : Promise.resolve([]),
  ]);
  return {
    executives,
    partners,
    projects: projects.map((p) => ({ id: p.id, name: projectName(p.publishedVersion?.snapshot, p.draft) })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

async function listExecutivesUnchecked() {
  const members = await db.userMembership.findMany({
    where: { role: "SALES_EXECUTIVE", active: true, user: { active: true } },
    select: { user: { select: { id: true, name: true } } },
    distinct: ["userId"],
  });
  return members.map((m) => m.user).sort((a, b) => a.name.localeCompare(b.name));
}

export async function listExecutives(actor: Actor | null) {
  authorize(actor, "lead:assign");
  return listExecutivesUnchecked();
}

export async function getLeadAdmin(actor: Actor | null, id: string) {
  const lead = await getLeadStaff(actor, id);
  const writeScopeOk = can(actor, "lead:read:all") || lead.assignedToId === actor!.userId;
  const [tasks, projects, partners] = await Promise.all([
    db.task.findMany({ where: { leadId: id }, orderBy: [{ doneAt: { sort: "asc", nulls: "first" } }, { dueAt: "asc" }], take: 100 }),
    db.project.findMany({ where: { id: { in: lead.interests.map((i) => i.projectId) } }, select: { id: true, draft: true, publishedVersion: { select: { snapshot: true } } } }),
    db.partnerProfile.findMany({ where: { id: { in: lead.disputes.map((d) => d.raisedByPartnerId) } }, select: { id: true, companyName: true } }),
  ]);
  const names = await userNames([
    lead.assignedToId,
    ...lead.activities.map((a) => a.actorId),
    ...lead.statusHistory.map((h) => h.actorId),
    ...lead.assignments.flatMap((a) => [a.assigneeId, a.assignedById]),
    ...tasks.map((t) => t.assigneeId),
  ]);
  const nameOf = (uid: string | null | undefined) => (uid ? (names.get(uid) ?? "Unknown user") : null);
  const projectNames = new Map(projects.map((p) => [p.id, projectName(p.publishedVersion?.snapshot, p.draft)]));
  const partnerNames = new Map(partners.map((p) => [p.id, p.companyName]));
  const timeline = [
    ...lead.activities.map((a) => ({ id: `a:${a.id}`, kind: a.kind, body: a.body, actor: nameOf(a.actorId), at: a.createdAt })),
    ...lead.statusHistory.map((h) => ({ id: `s:${h.id}`, kind: "status_change", body: `${h.fromStatus ?? "—"} → ${h.toStatus}${h.reason ? ` (${h.reason})` : ""}`, actor: nameOf(h.actorId), at: h.createdAt })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  return {
    lead: {
      id: lead.id, name: lead.name, phone: lead.phone, email: lead.email, status: lead.status, source: lead.source, score: lead.score, lostReason: lead.lostReason,
      assignedToId: lead.assignedToId, assigneeName: nameOf(lead.assignedToId), ownerPartner: lead.ownerPartner, ownershipExpiresAt: lead.ownershipExpiresAt,
      createdAt: lead.createdAt, firstContactedAt: lead.firstContactedAt, preferences: lead.preferences, attribution: lead.attribution, notes: lead.notes,
    },
    interests: lead.interests.map((i) => ({ projectId: i.projectId, name: projectNames.get(i.projectId) ?? "Project" })),
    timeline,
    tasks: tasks.map((t) => ({ id: t.id, title: t.title, dueAt: t.dueAt, doneAt: t.doneAt, assignee: nameOf(t.assigneeId) })),
    consents: lead.consents.map((c) => ({ id: c.id, type: c.type, granted: c.granted, textVersion: c.textVersion, source: c.source, createdAt: c.createdAt })),
    disputes: lead.disputes.map((d) => ({ id: d.id, status: d.status, note: d.note, resolution: d.resolution, createdAt: d.createdAt, resolvedAt: d.resolvedAt, partnerName: partnerNames.get(d.raisedByPartnerId) ?? "Partner" })),
    assignments: lead.assignments.map((a) => ({ id: a.id, assignee: nameOf(a.assigneeId), by: nameOf(a.assignedById), method: a.method, active: a.active, createdAt: a.createdAt })),
    capabilities: {
      write: can(actor, "lead:write") && writeScopeOk,
      assign: can(actor, "lead:assign"),
      allowedNext: can(actor, "lead:write") && writeScopeOk ? allowedTransitions(lead.status, "staff") : [],
    },
  };
}

/* ───────────────────────── tasks ───────────────────────── */

const taskSchema = z.object({
  title: z.string().trim().min(2, "Enter a task title").max(200),
  dueAt: z.coerce.date().nullable().optional(),
});

export async function createLeadTask(actor: Actor | null, leadId: string, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "lead:write");
  const input = taskSchema.parse(raw);
  const scope: Prisma.LeadWhereInput = can(actor, "lead:read:all") ? {} : { assignedToId: actor.userId };
  const lead = await db.lead.findFirst({ where: { id: leadId, deletedAt: null, ...scope }, select: { id: true, assignedToId: true } });
  if (!lead) throw notFound("Lead");
  const assigneeId = lead.assignedToId ?? actor.userId;
  const task = await db.task.create({ data: { leadId, assigneeId, title: input.title, dueAt: input.dueAt ?? null } });
  await audit({ actorId: actor.userId, action: "lead.task_create", resource: "lead", resourceId: leadId, meta: { taskId: task.id }, requestId: ctx.requestId, ip: ctx.ip });
  return { id: task.id };
}

export async function setTaskDone(actor: Actor | null, leadId: string, taskId: string, done: boolean) {
  authorize(actor, "lead:write");
  const scope: Prisma.LeadWhereInput = can(actor, "lead:read:all") ? {} : { assignedToId: actor.userId };
  const task = await db.task.findFirst({ where: { id: taskId, leadId, lead: { deletedAt: null, ...scope } }, select: { id: true } });
  if (!task) throw notFound("Task");
  await db.task.update({ where: { id: taskId }, data: { doneAt: done ? new Date() : null } });
  return { id: taskId };
}

/* ───────────────────────── bulk assign ───────────────────────── */

const bulkAssignSchema = z.object({
  ids: z.array(z.string().min(1).max(40)).min(1).max(100),
  assigneeId: z.string().min(1).max(40).optional(),
  auto: z.boolean().optional(),
}).refine((v) => !!v.assigneeId !== !!v.auto, { path: ["assigneeId"], message: "Choose an assignee or round-robin" });

export async function bulkAssignLeads(actor: Actor | null, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "lead:assign");
  const input = bulkAssignSchema.parse(raw);
  const ids = [...new Set(input.ids)];
  const visible = new Set((await db.lead.findMany({ where: { id: { in: ids }, deletedAt: null, ...leadScope(actor) }, select: { id: true } })).map((l) => l.id));
  const failed: { id: string; message: string }[] = [];
  let assigned = 0;
  for (const id of ids) {
    if (!visible.has(id)) {
      failed.push({ id, message: "Lead not found" });
      continue;
    }
    try {
      if (input.auto) await autoAssignLead(actor, id, ctx);
      else await assignLead(actor, id, input.assigneeId!, ctx);
      assigned++;
    } catch (e) {
      failed.push({ id, message: e instanceof Error ? e.message : "Failed" });
    }
  }
  return { assigned, failed };
}

/* ───────────────────────── export ───────────────────────── */

export const exportSchema = z.object({
  reason: z.string().trim().min(10, "Describe why you need this export (at least 10 characters)").max(300),
  filters: leadFilterSchema.omit({ page: true }).partial().default({}),
});

const EXPORT_COLUMNS = ["name", "phone", "email", "status", "source", "score", "lostReason", "ownerPartnerId", "assignedToId", "ownershipExpiresAt", "createdAt"];

export async function exportLeadsFiltered(actor: Actor | null, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "lead:export");
  authorize(actor, "lead:read:all");
  const input = exportSchema.parse(raw);
  await rateLimit(`lead-export:${actor.userId}`, 5, 3600);
  const where = filterWhere({ ...input.filters, page: 1 });
  const rows = await db.lead.findMany({ where, orderBy: { createdAt: "desc" }, take: MAX_EXPORT_ROWS });
  await audit({
    actorId: actor.userId,
    action: "lead.export",
    resource: "lead",
    meta: { scope: "staff", reason: input.reason, count: rows.length, truncated: rows.length === MAX_EXPORT_ROWS, filters: JSON.parse(JSON.stringify(input.filters)) },
    requestId: ctx.requestId,
    ip: ctx.ip,
  });
  return { csv: toSafeCsv(EXPORT_COLUMNS, rows), count: rows.length };
}

/* ───────────────────────── disputes ───────────────────────── */

export async function listDisputesAdmin(actor: Actor | null, status?: string) {
  const disputes = await listDisputes(actor, { status });
  const partnerIds = [...new Set(disputes.flatMap((d) => [d.raisedByPartnerId, d.lead.ownerPartnerId].filter((x): x is string => !!x)))];
  const partners = await db.partnerProfile.findMany({ where: { id: { in: partnerIds } }, select: { id: true, companyName: true } });
  const names = new Map(partners.map((p) => [p.id, p.companyName]));
  return disputes.map((d) => ({
    id: d.id,
    status: d.status,
    note: d.note,
    resolution: d.resolution,
    createdAt: d.createdAt,
    resolvedAt: d.resolvedAt,
    lead: { id: d.lead.id, name: d.lead.name, ownershipExpiresAt: d.lead.ownershipExpiresAt, createdAt: d.lead.createdAt },
    raisedBy: names.get(d.raisedByPartnerId) ?? "Partner",
    currentOwner: d.lead.ownerPartnerId ? (names.get(d.lead.ownerPartnerId) ?? "Partner") : null,
  }));
}

/* ───────────────────────── support ───────────────────────── */

const ticketStatuses = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"] as const;

export async function listTicketsStaff(actor: Actor | null, opts: { status?: string; q?: string; page?: number } = {}) {
  authorize(actor, "support:manage");
  const status = z.enum(ticketStatuses).optional().catch(undefined).parse(opts.status || undefined);
  const q = opts.q?.trim().slice(0, 80);
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const where: Prisma.SupportTicketWhereInput = { ...(status ? { status } : {}), ...(q ? { subject: { contains: q, mode: "insensitive" } } : {}) };
  const [total, rows] = await Promise.all([
    db.supportTicket.count({ where }),
    db.supportTicket.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { _count: { select: { replies: true } } } }),
  ]);
  const names = await userNames(rows.flatMap((r) => [r.userId, r.assigneeId]));
  return {
    items: rows.map((r) => ({ id: r.id, subject: r.subject, status: r.status, replies: r._count.replies, from: names.get(r.userId) ?? "User", assignee: r.assigneeId ? (names.get(r.assigneeId) ?? "Unknown") : null, updatedAt: r.updatedAt, createdAt: r.createdAt })),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

export async function getTicketStaff(actor: Actor | null, id: string) {
  authorize(actor, "support:manage");
  const t = await db.supportTicket.findUnique({ where: { id }, include: { replies: { orderBy: { createdAt: "asc" } } } });
  if (!t) throw notFound("Ticket");
  const names = await userNames([t.userId, t.assigneeId, ...t.replies.map((r) => r.authorId)]);
  const staff = await db.userMembership.findMany({
    where: { active: true, role: { in: ["SUPER_ADMIN", "OPERATIONS_ADMIN", "SALES_MANAGER"] }, user: { active: true } },
    select: { user: { select: { id: true, name: true } } },
    distinct: ["userId"],
  });
  return {
    id: t.id, subject: t.subject, body: t.body, status: t.status, createdAt: t.createdAt, updatedAt: t.updatedAt,
    from: names.get(t.userId) ?? "User", requesterId: t.userId, assigneeId: t.assigneeId,
    replies: t.replies.map((r) => ({ id: r.id, body: r.body, at: r.createdAt, author: names.get(r.authorId) ?? "User", staff: r.authorId !== t.userId })),
    assignable: staff.map((s) => s.user).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export async function replyTicketStaff(actor: Actor | null, id: string, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "support:manage");
  const { body } = z.object({ body: z.string().trim().min(1, "Write a reply").max(4000) }).parse(raw);
  await rateLimit(`ticket-staff-reply:${actor.userId}`, 120, 3600);
  const t = await db.supportTicket.findUnique({ where: { id }, select: { id: true, userId: true, status: true, subject: true } });
  if (!t) throw notFound("Ticket");
  if (t.status === "CLOSED") throw new HttpError(409, "conflict", "This ticket is closed");
  await db.$transaction(async (tx) => {
    await tx.supportReply.create({ data: { ticketId: id, authorId: actor.userId, body } });
    await tx.supportTicket.update({ where: { id }, data: { status: t.status === "OPEN" ? "IN_PROGRESS" : t.status, assigneeId: actor.userId } });
    await audit({ actorId: actor.userId, action: "support.reply", resource: "support_ticket", resourceId: id, requestId: ctx.requestId, ip: ctx.ip }, tx);
    await createNotification({ userId: t.userId, kind: "support.reply", title: "Support replied to your ticket", body: t.subject, href: `/partner/support/${id}`, dedupeKey: `ticket:${id}:reply:${Date.now()}` }, tx);
  });
  return { id };
}

export async function updateTicketStaff(actor: Actor | null, id: string, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "support:manage");
  const input = z.object({ status: z.enum(ticketStatuses).optional(), assigneeId: z.string().min(1).max(40).nullable().optional() }).refine((v) => v.status !== undefined || v.assigneeId !== undefined, { message: "Nothing to update" }).parse(raw);
  const t = await db.supportTicket.findUnique({ where: { id }, select: { id: true, status: true, assigneeId: true } });
  if (!t) throw notFound("Ticket");
  if (input.assigneeId) {
    const ok = await db.userMembership.findFirst({ where: { userId: input.assigneeId, active: true, role: { in: ["SUPER_ADMIN", "OPERATIONS_ADMIN", "SALES_MANAGER"] }, user: { active: true } }, select: { id: true } });
    if (!ok) throw new HttpError(422, "validation_error", "Invalid input", { assigneeId: "Choose an active support staff member" });
  }
  await db.supportTicket.update({ where: { id }, data: { ...(input.status ? { status: input.status } : {}), ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}) } });
  await audit({ actorId: actor.userId, action: "support.update", resource: "support_ticket", resourceId: id, meta: { from: { status: t.status, assigneeId: t.assigneeId }, to: input }, requestId: ctx.requestId, ip: ctx.ip });
  return { id };
}

/* ───────────────────────── partner overview ───────────────────────── */

export async function getPartnerOverview(actor: Actor | null, id: string) {
  authorize(actor, "partner:read");
  const [leads, links, reviewer, setting] = await Promise.all([
    db.lead.count({ where: { ownerPartnerId: id, deletedAt: null } }),
    db.referralLink.aggregate({ where: { partnerId: id }, _sum: { clicks: true }, _count: { _all: true } }),
    db.partnerProfile.findUnique({ where: { id }, select: { reviewedById: true } }).then((p) => (p?.reviewedById ? db.user.findUnique({ where: { id: p.reviewedById }, select: { name: true } }) : null)),
    db.appSetting.findUnique({ where: { key: "partner.kycRequired" } }),
  ]);
  return { leads, referralLinks: links._count._all, referralClicks: links._sum.clicks ?? 0, reviewerName: reviewer?.name ?? null, kycRequired: setting?.value !== false };
}

export async function assertKycDocOfPartner(actor: Actor | null, partnerId: string, docId: string) {
  authorize(actor, "partner:read");
  const doc = await db.partnerKycDocument.findFirst({ where: { id: docId, partnerId }, select: { id: true } });
  if (!doc) throw notFound("Document");
}
