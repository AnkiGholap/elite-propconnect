import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, can, UnauthorizedError, type Actor } from "@/server/permissions";
import { HttpError, conflict, notFound } from "@/server/security/api";
import { rateLimit } from "@/server/security/rate-limit";
import { createNotification, notifyRoles } from "@/server/services/notifications";
import { requireApprovedPartner, type RequestCtx } from "@/server/services/partners";
import { contactKeys, normaliseEmail, normalisePhone } from "@/features/crm/contact-key";
import { toSafeCsv } from "@/features/crm/csv";
import { computeLeadScore } from "@/features/crm/score";
import {
  PARTNER_VISIBLE_ACTIVITY_KINDS,
  LEAD_CONSENT_VERSION,
  activitySchema,
  createLeadSchema,
  duplicateDisputeSchema,
  leadPreferencesSchema,
  statusChangeSchema,
  type LeadPreferences,
} from "@/features/crm/schema";
import { allowedTransitions, canTransition, type LeadStatusValue, type StatusActorKind } from "@/features/crm/status";
import { parseSnapshot } from "@/features/partners/projects";
import { z } from "zod";

export { normaliseContactKey } from "@/features/crm/contact-key";

/**
 * Lead service.
 *
 * Partner-facing (approved partner only; every query is scoped by ownerPartnerId = the caller's partner id,
 * and objects of other partners answer 404, never 403):
 *   createPartnerLead, raiseDuplicateDispute, listPartnerLeads, getPartnerLead, updatePartnerLeadStatus,
 *   addPartnerActivity, exportPartnerLeads
 * Staff-facing (explicit permission):
 *   listLeadsStaff / getLeadStaff                      lead:read:all, or lead:read:assigned (own assignments only)
 *   updateLeadStatusStaff / addInternalNote            lead:write (+ assignment scope for assigned-only roles)
 *   assignLead / autoAssignLead / transferOwnership / extendOwnership   lead:assign
 *   listDisputes / resolveDispute                      lead:dispute
 *   exportLeadsStaff                                   lead:export
 */

type Tx = Prisma.TransactionClient;

const DEFAULT_LOCK_DAYS = 90;
const DAY = 86_400_000;
const hashKey = (k: string) => createHash("sha256").update(k).digest("hex").slice(0, 16);

async function lockDays(tx: Tx): Promise<number> {
  const s = await tx.appSetting.findUnique({ where: { key: "lead.lockDays" } });
  const n = typeof s?.value === "number" ? s.value : Number(s?.value);
  return Number.isInteger(n) && n >= 1 && n <= 730 ? n : DEFAULT_LOCK_DAYS;
}

/** Serialises concurrent work on the same contact identity for the rest of the transaction. */
async function lockKeys(tx: Tx, keys: string[]) {
  for (const k of [...keys].sort()) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`lead:${k}`}, 0))`;
}

async function lockLeadRow(tx: Tx, id: string) {
  await tx.$executeRaw`SELECT id FROM leads WHERE id = ${id} FOR UPDATE`;
}

const prefs = (raw: unknown): LeadPreferences => leadPreferencesSchema.parse(raw ?? {});

function scoreFor(lead: { phone: string | null; email: string | null; status: string; preferences: unknown }, interestCount: number) {
  const p = prefs(lead.preferences);
  return computeLeadScore({
    hasPhone: !!lead.phone,
    hasEmail: !!lead.email,
    projectInterestCount: interestCount,
    hasBudget: p.budgetMinPaise !== null || p.budgetMaxPaise !== null,
    hasConfiguration: p.bedrooms.length > 0 || p.propertyTypes.length > 0,
    hasLocationPreference: !!p.locality,
    timeline: p.timeline,
    status: lead.status,
  });
}

async function emit(tx: Tx, type: string, leadId: string, actorId: string | null, payload: Prisma.InputJsonValue) {
  await tx.outboxEvent.create({ data: { type, resourceId: leadId, actorId, payload } });
}

/* ───────────────────────── creation with dedupe ───────────────────────── */

export type CreateLeadOutcome =
  | { outcome: "created"; leadId: string; ownershipExpiresAt: Date }
  | { outcome: "existing"; leadId: string }
  | { outcome: "duplicate" };

export async function createPartnerLead(actor: Actor | null, raw: unknown, ctx: RequestCtx = {}): Promise<CreateLeadOutcome> {
  const partnerId = await requireApprovedPartner(actor);
  const input = createLeadSchema.parse(raw);
  await rateLimit(`lead-create:${partnerId}`, 60, 3600);

  const phone = normalisePhone(input.phone);
  const email = normaliseEmail(input.email);
  const keys = contactKeys({ phone: input.phone, email: input.email });
  const primaryKey = keys[0]!;
  const projectIds = [...new Set(input.projectIds)];
  const now = new Date();

  const result = await db.$transaction(async (tx): Promise<CreateLeadOutcome> => {
    await lockKeys(tx, keys);

    if (projectIds.length) {
      const visible = await tx.project.count({ where: { id: { in: projectIds }, status: "PUBLISHED", deletedAt: null, publishedVersionId: { not: null } } });
      if (visible !== projectIds.length) throw new HttpError(422, "validation_error", "Invalid input", { projectIds: "One or more selected projects are not available" });
    }

    const matches = await tx.lead.findMany({
      where: { deletedAt: null, OR: [{ contactKey: { in: keys } }, ...(email ? [{ email: { equals: email, mode: "insensitive" as const } }] : [])] },
      select: { id: true, ownerPartnerId: true, ownershipExpiresAt: true },
    });
    const active = matches.filter((m) => m.ownershipExpiresAt && m.ownershipExpiresAt > now);
    const foreign = active.find((m) => m.ownerPartnerId !== partnerId);
    if (foreign) {
      await audit({ actorId: actor!.userId, action: "lead.duplicate_blocked", resource: "lead", meta: { partnerId, keyHash: hashKey(primaryKey) }, requestId: ctx.requestId, ip: ctx.ip }, tx);
      return { outcome: "duplicate" };
    }
    const own = active.find((m) => m.ownerPartnerId === partnerId);
    if (own) return { outcome: "existing", leadId: own.id };

    const expires = new Date(now.getTime() + (await lockDays(tx)) * DAY);
    const preferences = input.preferences;
    const draft = { phone: phone ? `+${phone}` : null, email, status: "NEW", preferences };
    const lead = await tx.lead.create({
      data: {
        name: input.name,
        phone: draft.phone,
        email,
        contactKey: primaryKey,
        source: "PARTNER",
        status: "NEW",
        ownerPartnerId: partnerId,
        ownershipExpiresAt: expires,
        preferences: preferences as Prisma.InputJsonValue,
        attribution: { channel: "partner", partnerId },
        score: scoreFor(draft, projectIds.length),
        interests: { create: projectIds.map((projectId) => ({ projectId })) },
        statusHistory: { create: { fromStatus: null, toStatus: "NEW", actorId: actor!.userId } },
        activities: {
          create: [
            { kind: "created", actorId: actor!.userId, body: "Lead registered by partner" },
            ...(input.notes ? [{ kind: "partner_note", actorId: actor!.userId, body: input.notes }] : []),
          ],
        },
      },
    });
    await tx.consentRecord.create({
      data: { leadId: lead.id, subjectKey: primaryKey, type: "CONTACT", granted: true, textVersion: LEAD_CONSENT_VERSION, source: `partner:${partnerId}`, ipAddress: ctx.ip ?? null },
    });
    await audit({ actorId: actor!.userId, action: "lead.create", resource: "lead", resourceId: lead.id, meta: { partnerId, source: "PARTNER" }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    await emit(tx, "lead.created", lead.id, actor!.userId, { partnerId, source: "PARTNER" });
    return { outcome: "created", leadId: lead.id, ownershipExpiresAt: expires };
  });

  if (result.outcome === "created") {
    await notifyRoles(["SALES_MANAGER", "OPERATIONS_ADMIN", "SUPER_ADMIN"], {
      kind: "lead.partner_created",
      title: "New partner lead",
      body: input.name,
      href: `/admin/leads/${result.leadId}`,
      dedupeKey: `lead:${result.leadId}:created`,
    }).catch(() => 0);
  }
  return result;
}

/**
 * Offers a non-disclosing review request when a registration was blocked as a duplicate.
 * The response is identical whether or not a conflicting lead exists, so it cannot be used to probe ownership.
 */
export async function raiseDuplicateDispute(actor: Actor | null, raw: unknown, ctx: RequestCtx = {}) {
  const partnerId = await requireApprovedPartner(actor);
  const input = duplicateDisputeSchema.parse(raw);
  const keys = contactKeys(input);
  if (keys.length === 0) throw new HttpError(422, "validation_error", "Invalid input", { phone: "Provide a phone number or an email address" });
  await rateLimit(`lead-dispute:${partnerId}`, 10, 86_400);
  const now = new Date();

  const disputeId = await db.$transaction(async (tx) => {
    await lockKeys(tx, keys);
    const email = normaliseEmail(input.email);
    const target = await tx.lead.findFirst({
      where: {
        deletedAt: null,
        ownershipExpiresAt: { gt: now },
        NOT: { ownerPartnerId: partnerId },
        OR: [{ contactKey: { in: keys } }, ...(email ? [{ email: { equals: email, mode: "insensitive" as const } }] : [])],
      },
      select: { id: true },
    });
    if (!target) return null;
    const open = await tx.leadDispute.findFirst({ where: { leadId: target.id, raisedByPartnerId: partnerId, status: "OPEN" }, select: { id: true } });
    if (open) return open.id;
    const d = await tx.leadDispute.create({ data: { leadId: target.id, raisedByPartnerId: partnerId, note: input.note || null } });
    await audit({ actorId: actor!.userId, action: "lead.dispute_raise", resource: "lead_dispute", resourceId: d.id, meta: { leadId: target.id, partnerId }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return d.id;
  });
  if (disputeId) {
    await notifyRoles(["SALES_MANAGER", "OPERATIONS_ADMIN", "SUPER_ADMIN"], { kind: "lead.dispute", title: "Lead ownership dispute raised", href: "/admin/leads/disputes", dedupeKey: `dispute:${disputeId}:raised` }).catch(() => 0);
  }
  return { submitted: true as const };
}

/* ───────────────────────── partner reads and updates ───────────────────────── */

const partnerLeadSelect = {
  id: true, name: true, phone: true, email: true, status: true, score: true, lostReason: true,
  ownershipExpiresAt: true, createdAt: true, updatedAt: true,
} satisfies Prisma.LeadSelect;

export async function listPartnerLeads(actor: Actor | null, opts: { status?: string; q?: string; cursor?: string; limit?: number } = {}) {
  const partnerId = await requireApprovedPartner(actor);
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 50);
  const status = z.enum(["NEW", "CONTACTED", "QUALIFIED", "SITE_VISIT", "NEGOTIATION", "BOOKED", "LOST"]).optional().parse(opts.status || undefined);
  const q = opts.q?.trim();
  const digits = q?.replace(/\D/g, "");
  const rows = await db.lead.findMany({
    where: {
      ownerPartnerId: partnerId,
      deletedAt: null,
      ...(status ? { status } : {}),
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, ...(digits && digits.length >= 4 ? [{ phone: { contains: digits } }] : [])] } : {}),
    },
    select: partnerLeadSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
  });
  const items = rows.slice(0, limit);
  return { items, nextCursor: rows.length > limit ? items[items.length - 1]!.id : null };
}

export async function getPartnerLead(actor: Actor | null, id: string) {
  const partnerId = await requireApprovedPartner(actor);
  const lead = await db.lead.findFirst({
    where: { id, ownerPartnerId: partnerId, deletedAt: null },
    select: {
      ...partnerLeadSelect,
      preferences: true,
      interests: { select: { projectId: true, project: { select: { publishedVersion: { select: { snapshot: true } } } } } },
      statusHistory: { select: { id: true, fromStatus: true, toStatus: true, reason: true, createdAt: true }, orderBy: { createdAt: "desc" } },
      activities: { where: { kind: { in: PARTNER_VISIBLE_ACTIVITY_KINDS } }, select: { id: true, kind: true, body: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 100 },
      tasks: { where: { assigneeId: actor!.userId }, select: { id: true, title: true, dueAt: true, doneAt: true }, orderBy: { dueAt: "asc" } },
      visits: { select: { id: true, status: true, scheduledAt: true, projectId: true }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!lead) throw notFound("Lead");
  const active = !!lead.ownershipExpiresAt && lead.ownershipExpiresAt > new Date();
  return {
    ...lead,
    preferences: prefs(lead.preferences),
    interests: lead.interests.map((i) => ({ projectId: i.projectId, name: parseSnapshot(i.project.publishedVersion?.snapshot)?.name ?? "Project" })),
    ownershipActive: active,
    allowedNext: active ? allowedTransitions(lead.status, "partner") : [],
  };
}

async function transition(tx: Tx, leadId: string, to: LeadStatusValue, kind: StatusActorKind, actorId: string, reason: string, scope: Prisma.LeadWhereInput, requireActiveOwnership: boolean) {
  await lockLeadRow(tx, leadId);
  const lead = await tx.lead.findFirst({ where: { id: leadId, deletedAt: null, ...scope }, include: { _count: { select: { interests: true } } } });
  if (!lead) throw notFound("Lead");
  if (requireActiveOwnership && (!lead.ownershipExpiresAt || lead.ownershipExpiresAt <= new Date())) {
    throw conflict("Ownership of this lead has expired. Contact the sales team to extend it.");
  }
  if (!canTransition(lead.status, to, kind)) {
    throw new HttpError(422, "invalid_transition", `A ${lead.status.toLowerCase().replace("_", " ")} lead cannot move to ${to.toLowerCase().replace("_", " ")}`, { status: "Transition not allowed" });
  }
  const updated = await tx.lead.update({
    where: { id: lead.id },
    data: {
      status: to,
      lostReason: to === "LOST" ? reason : null,
      score: scoreFor({ ...lead, status: to }, lead._count.interests),
      ...(to === "CONTACTED" && !lead.firstContactedAt ? { firstContactedAt: new Date() } : {}),
    },
    select: { id: true, status: true, score: true },
  });
  await tx.leadStatusHistory.create({ data: { leadId, fromStatus: lead.status, toStatus: to, actorId, reason: reason || null } });
  await tx.leadActivity.create({ data: { leadId, kind: "status", actorId, body: `Status changed from ${lead.status} to ${to}${reason ? `: ${reason}` : ""}` } });
  await emit(tx, "lead.status_changed", leadId, actorId, { from: lead.status, to });
  return { updated, from: lead.status };
}

export async function updatePartnerLeadStatus(actor: Actor | null, id: string, raw: unknown, ctx: RequestCtx = {}) {
  const partnerId = await requireApprovedPartner(actor);
  const input = statusChangeSchema.parse(raw);
  const r = await db.$transaction(async (tx) => {
    const out = await transition(tx, id, input.status, "partner", actor!.userId, input.reason, { ownerPartnerId: partnerId }, true);
    await audit({ actorId: actor!.userId, action: "lead.status", resource: "lead", resourceId: id, meta: { from: out.from, to: input.status }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return out.updated;
  });
  return r;
}

export async function addPartnerActivity(actor: Actor | null, id: string, raw: unknown, ctx: RequestCtx = {}) {
  const partnerId = await requireApprovedPartner(actor);
  const input = activitySchema.parse(raw);
  await rateLimit(`lead-activity:${partnerId}`, 300, 3600);
  const lead = await db.lead.findFirst({ where: { id, ownerPartnerId: partnerId, deletedAt: null }, select: { id: true, ownershipExpiresAt: true } });
  if (!lead) throw notFound("Lead");
  if (!lead.ownershipExpiresAt || lead.ownershipExpiresAt <= new Date()) throw conflict("Ownership of this lead has expired. Contact the sales team to extend it.");
  const a = await db.leadActivity.create({ data: { leadId: id, actorId: actor!.userId, kind: input.kind, body: input.body }, select: { id: true, kind: true, body: true, createdAt: true } });
  void ctx;
  return a;
}

const EXPORT_COLUMNS = ["name", "phone", "email", "status", "score", "lostReason", "ownershipExpiresAt", "createdAt"];

export async function exportPartnerLeads(actor: Actor | null, ctx: RequestCtx = {}) {
  const partnerId = await requireApprovedPartner(actor);
  await rateLimit(`lead-export:${partnerId}`, 5, 3600);
  const rows = await db.lead.findMany({ where: { ownerPartnerId: partnerId, deletedAt: null }, select: partnerLeadSelect, orderBy: { createdAt: "desc" }, take: 5000 });
  await audit({ actorId: actor!.userId, action: "lead.export", resource: "lead", meta: { scope: "partner", partnerId, count: rows.length }, requestId: ctx.requestId, ip: ctx.ip });
  return toSafeCsv(EXPORT_COLUMNS, rows);
}

/* ───────────────────────── staff ───────────────────────── */

function staffScope(actor: Actor): Prisma.LeadWhereInput {
  if (can(actor, "lead:read:all")) return {};
  if (can(actor, "lead:read:assigned")) return { assignedToId: actor.userId };
  return { id: "__none__" };
}

function requireStaffRead(actor: Actor | null): asserts actor is Actor {
  if (!actor) throw new UnauthorizedError();
  if (can(actor, "lead:read:all")) authorize(actor, "lead:read:all");
  else authorize(actor, "lead:read:assigned");
}

export async function listLeadsStaff(actor: Actor | null, opts: { status?: string; q?: string; ownerPartnerId?: string; cursor?: string; limit?: number } = {}) {
  requireStaffRead(actor);
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 50);
  const status = z.enum(["NEW", "CONTACTED", "QUALIFIED", "SITE_VISIT", "NEGOTIATION", "BOOKED", "LOST"]).optional().parse(opts.status || undefined);
  const q = opts.q?.trim();
  const rows = await db.lead.findMany({
    where: {
      deletedAt: null,
      ...staffScope(actor),
      ...(status ? { status } : {}),
      ...(opts.ownerPartnerId ? { ownerPartnerId: opts.ownerPartnerId } : {}),
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { phone: { contains: q.replace(/\D/g, "") || "~" } }] } : {}),
    },
    include: { ownerPartner: { select: { id: true, companyName: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
  });
  const items = rows.slice(0, limit);
  return { items, nextCursor: rows.length > limit ? items[items.length - 1]!.id : null };
}

export async function getLeadStaff(actor: Actor | null, id: string) {
  requireStaffRead(actor);
  const lead = await db.lead.findFirst({
    where: { id, deletedAt: null, ...staffScope(actor) },
    include: {
      ownerPartner: { select: { id: true, companyName: true, contactName: true } },
      interests: true,
      assignments: { orderBy: { createdAt: "desc" } },
      statusHistory: { orderBy: { createdAt: "desc" } },
      activities: { orderBy: { createdAt: "desc" }, take: 200 },
      disputes: { orderBy: { createdAt: "desc" } },
      consents: true,
    },
  });
  if (!lead) throw notFound("Lead");
  return lead;
}

function writeScope(actor: Actor): Prisma.LeadWhereInput {
  return can(actor, "lead:read:all") ? {} : { assignedToId: actor.userId };
}

export async function updateLeadStatusStaff(actor: Actor | null, id: string, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "lead:write");
  const input = statusChangeSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const out = await transition(tx, id, input.status, "staff", actor.userId, input.reason, writeScope(actor), false);
    await audit({ actorId: actor.userId, action: "lead.status", resource: "lead", resourceId: id, meta: { from: out.from, to: input.status }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return out.updated;
  });
}

export async function addInternalNote(actor: Actor | null, id: string, body: string) {
  authorize(actor, "lead:write");
  const text = z.string().trim().min(1).max(2000).parse(body);
  const lead = await db.lead.findFirst({ where: { id, deletedAt: null, ...writeScope(actor) }, select: { id: true } });
  if (!lead) throw notFound("Lead");
  return db.leadActivity.create({ data: { leadId: id, actorId: actor.userId, kind: "internal_note", body: text } });
}

async function assertAssignable(tx: Tx, userId: string) {
  const m = await tx.userMembership.findFirst({ where: { userId, role: "SALES_EXECUTIVE", active: true, user: { active: true } }, select: { id: true } });
  if (!m) throw new HttpError(422, "validation_error", "Invalid input", { assigneeId: "Assignee must be an active sales executive" });
}

async function applyAssignment(tx: Tx, actor: Actor, leadId: string, assigneeId: string, method: string, ctx: RequestCtx) {
  await lockLeadRow(tx, leadId);
  const lead = await tx.lead.findFirst({ where: { id: leadId, deletedAt: null }, select: { id: true, assignedToId: true } });
  if (!lead) throw notFound("Lead");
  await tx.leadAssignment.updateMany({ where: { leadId, active: true }, data: { active: false } });
  await tx.leadAssignment.create({ data: { leadId, assigneeId, assignedById: actor.userId, method, active: true } });
  await tx.lead.update({ where: { id: leadId }, data: { assignedToId: assigneeId } });
  await tx.leadActivity.create({ data: { leadId, kind: "internal_note", actorId: actor.userId, body: `Assigned (${method.toLowerCase()})` } });
  await audit({ actorId: actor.userId, action: "lead.assign", resource: "lead", resourceId: leadId, meta: { from: lead.assignedToId, to: assigneeId, method }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  await createNotification({ userId: assigneeId, kind: "lead.assigned", title: "A lead was assigned to you", href: `/admin/leads/${leadId}`, dedupeKey: `lead:${leadId}:assigned:${assigneeId}:${Date.now()}` }, tx);
}

export async function assignLead(actor: Actor | null, leadId: string, assigneeId: string, ctx: RequestCtx = {}) {
  authorize(actor, "lead:assign");
  await db.$transaction(async (tx) => {
    await assertAssignable(tx, assigneeId);
    await applyAssignment(tx, actor, leadId, assigneeId, "MANUAL", ctx);
  });
  return { leadId, assigneeId };
}

/** Round-robin: the active sales executive whose most recent assignment is oldest (never-assigned first). */
export async function autoAssignLead(actor: Actor | null, leadId: string, ctx: RequestCtx = {}) {
  authorize(actor, "lead:assign");
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('lead:round-robin', 0))`;
    const execs = await tx.userMembership.findMany({ where: { role: "SALES_EXECUTIVE", active: true, user: { active: true } }, select: { userId: true }, distinct: ["userId"] });
    if (execs.length === 0) throw conflict("No active sales executives available");
    const last = await tx.leadAssignment.groupBy({ by: ["assigneeId"], where: { assigneeId: { in: execs.map((e) => e.userId) } }, _max: { createdAt: true } });
    const lastBy = new Map(last.map((l) => [l.assigneeId, l._max.createdAt?.getTime() ?? 0]));
    const next = [...execs].sort((a, b) => (lastBy.get(a.userId) ?? 0) - (lastBy.get(b.userId) ?? 0) || a.userId.localeCompare(b.userId))[0]!;
    await applyAssignment(tx, actor, leadId, next.userId, "ROUND_ROBIN", ctx);
    return { leadId, assigneeId: next.userId };
  });
}

/** The only path that changes who owns a lead. Records assignment history and an audit entry, and notifies both partners without naming each other. */
async function changeOwnership(tx: Tx, actor: Actor, leadId: string, toPartnerId: string, reason: string, days: number | undefined, ctx: RequestCtx, method: string) {
  await lockLeadRow(tx, leadId);
  const lead = await tx.lead.findFirst({ where: { id: leadId, deletedAt: null }, select: { id: true, ownerPartnerId: true } });
  if (!lead) throw notFound("Lead");
  const to = await tx.partnerProfile.findUnique({ where: { id: toPartnerId }, select: { id: true, userId: true, status: true } });
  if (!to || to.status !== "APPROVED") throw new HttpError(422, "validation_error", "Invalid input", { toPartnerId: "Target partner must be an approved partner" });
  const expires = new Date(Date.now() + (days ?? (await lockDays(tx))) * DAY);
  await tx.lead.update({ where: { id: leadId }, data: { ownerPartnerId: toPartnerId, ownershipExpiresAt: expires } });
  await tx.leadAssignment.create({ data: { leadId, assigneeId: to.userId, assignedById: actor.userId, method, active: false } });
  await tx.leadActivity.create({ data: { leadId, kind: "internal_note", actorId: actor.userId, body: `Ownership transferred: ${reason}` } });
  await audit({ actorId: actor.userId, action: "lead.ownership_transfer", resource: "lead", resourceId: leadId, meta: { from: lead.ownerPartnerId, to: toPartnerId, reason }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  await emit(tx, "lead.ownership_transferred", leadId, actor.userId, { from: lead.ownerPartnerId, to: toPartnerId });
  await createNotification({ userId: to.userId, kind: "lead.ownership", title: "A lead was assigned to your account", href: `/partner/leads/${leadId}`, dedupeKey: `lead:${leadId}:owner:${toPartnerId}:${Date.now()}` }, tx);
  if (lead.ownerPartnerId && lead.ownerPartnerId !== toPartnerId) {
    const prev = await tx.partnerProfile.findUnique({ where: { id: lead.ownerPartnerId }, select: { userId: true } });
    if (prev) await createNotification({ userId: prev.userId, kind: "lead.ownership", title: "A lead you registered was reassigned after review", dedupeKey: `lead:${leadId}:lost:${lead.ownerPartnerId}:${Date.now()}` }, tx);
  }
  return expires;
}

export async function transferOwnership(actor: Actor | null, leadId: string, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "lead:assign");
  const input = z.object({ toPartnerId: z.string().min(1), reason: z.string().trim().min(5).max(500), lockDays: z.number().int().min(1).max(730).optional() }).parse(raw);
  const expires = await db.$transaction((tx) => changeOwnership(tx, actor, leadId, input.toPartnerId, input.reason, input.lockDays, ctx, "OWNERSHIP_TRANSFER"));
  return { leadId, ownershipExpiresAt: expires };
}

export async function extendOwnership(actor: Actor | null, leadId: string, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "lead:assign");
  const input = z.object({ days: z.number().int().min(1).max(730), reason: z.string().trim().min(5).max(500) }).parse(raw);
  return db.$transaction(async (tx) => {
    await lockLeadRow(tx, leadId);
    const lead = await tx.lead.findFirst({ where: { id: leadId, deletedAt: null, ownerPartnerId: { not: null } }, select: { ownershipExpiresAt: true, ownerPartnerId: true } });
    if (!lead) throw notFound("Lead");
    const base = lead.ownershipExpiresAt && lead.ownershipExpiresAt > new Date() ? lead.ownershipExpiresAt.getTime() : Date.now();
    const expires = new Date(base + input.days * DAY);
    await tx.lead.update({ where: { id: leadId }, data: { ownershipExpiresAt: expires } });
    await audit({ actorId: actor.userId, action: "lead.ownership_extend", resource: "lead", resourceId: leadId, meta: { days: input.days, reason: input.reason }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return { leadId, ownershipExpiresAt: expires };
  });
}

export async function listDisputes(actor: Actor | null, opts: { status?: string } = {}) {
  authorize(actor, "lead:dispute");
  const status = z.enum(["OPEN", "RESOLVED_KEEP", "RESOLVED_TRANSFER", "REJECTED"]).optional().parse(opts.status || undefined);
  return db.leadDispute.findMany({
    where: status ? { status } : {},
    include: { lead: { select: { id: true, name: true, ownerPartnerId: true, ownershipExpiresAt: true, createdAt: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}

export async function resolveDispute(actor: Actor | null, disputeId: string, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "lead:dispute");
  const input = z.object({ decision: z.enum(["KEEP", "TRANSFER", "REJECT"]), resolution: z.string().trim().min(5).max(1000) }).parse(raw);
  return db.$transaction(async (tx) => {
    const d = await tx.leadDispute.findUnique({ where: { id: disputeId } });
    if (!d) throw notFound("Dispute");
    if (d.status !== "OPEN") throw conflict("This dispute is already resolved");
    const raiser = await tx.partnerProfile.findUnique({ where: { id: d.raisedByPartnerId }, select: { userId: true } });
    if (raiser && raiser.userId === actor.userId) throw new HttpError(403, "forbidden", "You cannot resolve a dispute you raised");
    const status = input.decision === "KEEP" ? "RESOLVED_KEEP" : input.decision === "TRANSFER" ? "RESOLVED_TRANSFER" : "REJECTED";
    const res = await tx.leadDispute.updateMany({ where: { id: disputeId, status: "OPEN" }, data: { status, resolution: input.resolution, resolvedById: actor.userId, resolvedAt: new Date() } });
    if (res.count === 0) throw conflict("This dispute is already resolved");
    if (input.decision === "TRANSFER") await changeOwnership(tx, actor, d.leadId, d.raisedByPartnerId, `Dispute resolved: ${input.resolution}`, undefined, ctx, "DISPUTE_TRANSFER");
    await audit({ actorId: actor.userId, action: "lead.dispute_resolve", resource: "lead_dispute", resourceId: disputeId, meta: { decision: input.decision }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    if (raiser) await createNotification({ userId: raiser.userId, kind: "lead.dispute", title: "Your lead review request was decided", body: input.resolution, href: "/partner/leads", dedupeKey: `dispute:${disputeId}:resolved` }, tx);
    return { id: disputeId, status };
  });
}

export async function exportLeadsStaff(actor: Actor | null, opts: { status?: string } = {}, ctx: RequestCtx = {}) {
  authorize(actor, "lead:export");
  authorize(actor, "lead:read:all");
  await rateLimit(`lead-export:${actor.userId}`, 5, 3600);
  const status = z.enum(["NEW", "CONTACTED", "QUALIFIED", "SITE_VISIT", "NEGOTIATION", "BOOKED", "LOST"]).optional().parse(opts.status || undefined);
  const rows = await db.lead.findMany({ where: { deletedAt: null, ...(status ? { status } : {}) }, orderBy: { createdAt: "desc" }, take: 20_000 });
  await audit({ actorId: actor.userId, action: "lead.export", resource: "lead", meta: { scope: "staff", count: rows.length, status: status ?? null }, requestId: ctx.requestId, ip: ctx.ip });
  return toSafeCsv([...EXPORT_COLUMNS, "source", "ownerPartnerId", "assignedToId"], rows);
}
