import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { VisitStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, can, type Actor } from "@/server/permissions";
import { HttpError, conflict, notFound } from "@/server/security/api";
import { rateLimit } from "@/server/security/rate-limit";
import { createNotification, notifyRoles } from "@/server/services/notifications";
import { requireApprovedPartner, type RequestCtx } from "@/server/services/partners";
import { staffLeadScope } from "@/features/bookings/scope";
import { projectName } from "@/features/bookings/labels";
import { parseSnapshot } from "@/features/partners/projects";
import {
  ACTIVE_VISIT_STATUSES,
  SLOT_CONFLICT_MINUTES,
  VISIT_STATUSES,
  canVisitTransition,
  partnerVisitActionSchema,
  visitActionSchema,
  visitRequestSchema,
  type VisitAction,
  type VisitStatusValue,
} from "@/features/visits/schema";

/**
 * Site visit service.
 * Partner functions require an approved partner and are scoped to leads the partner owns (other partners' objects answer 404).
 * Staff functions require `visit:manage`; assignment-scoped roles only reach leads assigned to them.
 * Visits carry no location data. The customer confirm link exposes only first name, project, time and status.
 */

type Tx = Prisma.TransactionClient;
type Who = { kind: "partner"; partnerId: string } | { kind: "staff" };

const MIN = 60_000;
const LINK_MAX_DAYS = 14;
const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;
const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

const lockVisit = (tx: Tx, id: string) => tx.$executeRaw`SELECT id FROM site_visits WHERE id = ${id} FOR UPDATE`;

function bad(field: string, message: string): never {
  throw new HttpError(422, "validation_error", message, { [field]: message });
}

const visitSelect = {
  id: true,
  status: true,
  scheduledAt: true,
  outcome: true,
  feedback: true,
  requestedById: true,
  createdAt: true,
  updatedAt: true,
  confirmTokenExpiresAt: true,
  lead: { select: { id: true, name: true, assignedToId: true } },
  project: { select: { id: true, draft: true } },
  events: { select: { id: true, kind: true, note: true, createdAt: true }, orderBy: { createdAt: "desc" as const }, take: 12 },
} satisfies Prisma.SiteVisitSelect;

type VisitRow = Prisma.SiteVisitGetPayload<{ select: typeof visitSelect }>;

function shape(v: VisitRow) {
  return {
    id: v.id,
    status: v.status,
    scheduledAt: v.scheduledAt,
    outcome: v.outcome,
    feedback: v.feedback,
    createdAt: v.createdAt,
    leadId: v.lead.id,
    leadName: v.lead.name,
    projectId: v.project.id,
    projectName: projectName(v.project.draft),
    canClose: !!v.scheduledAt && v.scheduledAt.getTime() <= Date.now(),
    linkActive: !!v.confirmTokenExpiresAt && v.confirmTokenExpiresAt > new Date(),
    events: v.events,
  };
}
export type VisitView = ReturnType<typeof shape>;

async function assertNoSlotConflict(tx: Tx, leadId: string, projectId: string, slot: Date | undefined, excludeId: string | null) {
  const active = await tx.siteVisit.findMany({
    where: { leadId, projectId, status: { in: ACTIVE_VISIT_STATUSES }, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { status: true, scheduledAt: true },
  });
  for (const a of active) {
    const clash = slot
      ? !!a.scheduledAt && Math.abs(a.scheduledAt.getTime() - slot.getTime()) < SLOT_CONFLICT_MINUTES * MIN
      : a.status === "REQUESTED" && !a.scheduledAt;
    if (clash) throw conflict("This lead already has a visit for this project at that time");
  }
}

function assertFuture(slot: Date, field = "scheduledAt") {
  if (slot.getTime() < Date.now() - 5 * MIN) bad(field, "Choose a time in the future");
}

async function notifyStaffOfVisit(tx: Tx, leadAssignee: string | null, title: string, visitId: string, dedupe: string) {
  await notifyRoles(["SALES_MANAGER", "OPERATIONS_ADMIN"], { kind: "visit.update", title, href: "/admin/visits", dedupeKey: `visit:${visitId}:${dedupe}` }, tx);
  if (leadAssignee) await createNotification({ userId: leadAssignee, kind: "visit.update", title, href: "/admin/visits", dedupeKey: `visit:${visitId}:${dedupe}` }, tx);
}

/* ───────────────────────── creation ───────────────────────── */

async function createVisit(
  tx: Tx,
  p: { lead: { id: string; name: string; status: string; assignedToId: string | null; ownershipExpiresAt: Date | null }; projectId: string; scheduledAt?: Date; note?: string; actorId: string; partner: boolean },
) {
  if (p.lead.status === "LOST") throw conflict("A lost lead cannot be booked for a visit. Reopen it first.");
  if (p.partner && (!p.lead.ownershipExpiresAt || p.lead.ownershipExpiresAt <= new Date())) throw conflict("Ownership of this lead has expired. Contact the sales team to extend it.");
  const project = await tx.project.findFirst({ where: { id: p.projectId, status: "PUBLISHED", deletedAt: null }, select: { id: true } });
  if (!project) bad("projectId", "This project is not available for visits");
  if (p.scheduledAt) assertFuture(p.scheduledAt);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`visit:${p.lead.id}:${p.projectId}`}, 0))`;
  await assertNoSlotConflict(tx, p.lead.id, p.projectId, p.scheduledAt, null);
  const visit = await tx.siteVisit.create({
    data: { leadId: p.lead.id, projectId: p.projectId, status: "REQUESTED", scheduledAt: p.scheduledAt ?? null, requestedById: p.actorId },
    select: { id: true },
  });
  await tx.visitEvent.create({ data: { visitId: visit.id, kind: "requested", actorId: p.actorId, note: p.note || null } });
  await tx.leadActivity.create({ data: { leadId: p.lead.id, kind: "visit", actorId: p.actorId, body: "Site visit requested" } });
  await notifyStaffOfVisit(tx, p.lead.assignedToId, `Site visit requested for ${p.lead.name}`, visit.id, "requested");
  return visit;
}

export async function requestPartnerVisit(actor: Actor | null, raw: unknown, ctx: RequestCtx = {}) {
  const partnerId = await requireApprovedPartner(actor);
  const input = visitRequestSchema.parse(raw);
  await rateLimit(`visit-request:${partnerId}`, 60, 3600);
  const visit = await db.$transaction(async (tx) => {
    const lead = await tx.lead.findFirst({ where: { id: input.leadId, ownerPartnerId: partnerId, deletedAt: null }, select: { id: true, name: true, status: true, assignedToId: true, ownershipExpiresAt: true } });
    if (!lead) throw notFound("Lead");
    const v = await createVisit(tx, { lead, projectId: input.projectId, scheduledAt: input.scheduledAt, note: input.note, actorId: actor!.userId, partner: true });
    await audit({ actorId: actor!.userId, action: "visit.request", resource: "visit", resourceId: v.id, meta: { leadId: lead.id, projectId: input.projectId }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return v;
  });
  return { id: visit.id };
}

export async function requestVisitStaff(actor: Actor | null, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "visit:manage");
  const input = visitRequestSchema.parse(raw);
  const visit = await db.$transaction(async (tx) => {
    const lead = await tx.lead.findFirst({ where: { id: input.leadId, ...staffLeadScope(actor) }, select: { id: true, name: true, status: true, assignedToId: true, ownershipExpiresAt: true } });
    if (!lead) throw notFound("Lead");
    const v = await createVisit(tx, { lead, projectId: input.projectId, scheduledAt: input.scheduledAt, note: input.note, actorId: actor.userId, partner: false });
    await audit({ actorId: actor.userId, action: "visit.request", resource: "visit", resourceId: v.id, meta: { leadId: lead.id, projectId: input.projectId }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return v;
  });
  return { id: visit.id };
}

/* ───────────────────────── transitions ───────────────────────── */

async function applyAction(actor: Actor, who: Who, id: string, action: Exclude<VisitAction, { action: "link" }>, ctx: RequestCtx) {
  return db.$transaction(async (tx) => {
    await lockVisit(tx, id);
    const leadWhere: Prisma.LeadWhereInput = who.kind === "partner" ? { ownerPartnerId: who.partnerId, deletedAt: null } : staffLeadScope(actor);
    const v = await tx.siteVisit.findFirst({
      where: { id, lead: leadWhere },
      include: { lead: { select: { id: true, name: true, status: true, assignedToId: true, ownerPartner: { select: { userId: true } } } } },
    });
    if (!v) throw notFound("Visit");

    const target: VisitStatus = { schedule: "SCHEDULED", reschedule: "RESCHEDULED", cancel: "CANCELLED", complete: "COMPLETED", no_show: "NO_SHOW" }[action.action] as VisitStatus;
    if (!canVisitTransition(v.status, target)) {
      throw new HttpError(422, "invalid_transition", `A ${v.status.toLowerCase().replace("_", " ")} visit cannot be ${target.toLowerCase().replace("_", " ")}`);
    }

    const data: Prisma.SiteVisitUpdateManyMutationInput = { status: target };
    let note: string | null = null;
    if (action.action === "schedule" || action.action === "reschedule") {
      assertFuture(action.scheduledAt);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`visit:${v.leadId}:${v.projectId}`}, 0))`;
      await assertNoSlotConflict(tx, v.leadId, v.projectId, action.scheduledAt, v.id);
      data.scheduledAt = action.scheduledAt;
      note = action.action === "reschedule" ? action.reason || null : null;
    } else if (action.action === "cancel") {
      data.confirmToken = null;
      data.confirmTokenExpiresAt = null;
      note = action.reason || null;
    } else {
      if (!v.scheduledAt || v.scheduledAt.getTime() > Date.now()) throw conflict("A visit can only be closed once its scheduled time has passed");
      if (action.action === "complete") {
        data.outcome = action.outcome;
        data.feedback = action.feedback || null;
        note = action.outcome;
      } else note = action.note || null;
    }

    const { count } = await tx.siteVisit.updateMany({ where: { id, status: v.status }, data });
    if (count === 0) throw conflict("This visit was changed by someone else. Reload and try again.");
    await tx.visitEvent.create({ data: { visitId: id, kind: action.action, actorId: actor.userId, note } });

    if (action.action === "complete" && v.lead.status === "QUALIFIED") {
      await tx.lead.update({ where: { id: v.leadId }, data: { status: "SITE_VISIT" } });
      await tx.leadStatusHistory.create({ data: { leadId: v.leadId, fromStatus: "QUALIFIED", toStatus: "SITE_VISIT", actorId: actor.userId, reason: "Site visit completed" } });
    }
    await tx.leadActivity.create({ data: { leadId: v.leadId, kind: "visit", actorId: actor.userId, body: `Site visit ${target.toLowerCase().replace("_", " ")}` } });
    await audit({ actorId: actor.userId, action: `visit.${action.action}`, resource: "visit", resourceId: id, meta: { from: v.status, to: target }, requestId: ctx.requestId, ip: ctx.ip }, tx);

    const stamp = `${target}:${Date.now()}`;
    if (who.kind === "staff") {
      if (v.lead.ownerPartner?.userId) {
        await createNotification({ userId: v.lead.ownerPartner.userId, kind: "visit.update", title: `Site visit for ${v.lead.name}: ${target.toLowerCase().replace("_", " ")}`, href: `/partner/visits`, dedupeKey: `visit:${id}:${stamp}` }, tx);
      }
    } else await notifyStaffOfVisit(tx, v.lead.assignedToId, `Partner updated the visit for ${v.lead.name}: ${target.toLowerCase().replace("_", " ")}`, id, stamp);
    return { id, status: target };
  });
}

export async function actOnVisitStaff(actor: Actor | null, id: string, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "visit:manage");
  const input = visitActionSchema.parse(raw);
  if (input.action === "link") return issueConfirmLink(actor, { kind: "staff" }, id);
  return applyAction(actor, { kind: "staff" }, id, input, ctx);
}

export async function actOnPartnerVisit(actor: Actor | null, id: string, raw: unknown, ctx: RequestCtx = {}) {
  const partnerId = await requireApprovedPartner(actor);
  const input = partnerVisitActionSchema.parse(raw);
  await rateLimit(`visit-act:${partnerId}`, 120, 3600);
  if (input.action === "link") return issueConfirmLink(actor!, { kind: "partner", partnerId }, id);
  return applyAction(actor!, { kind: "partner", partnerId }, id, input, ctx);
}

/* ───────────────────────── customer confirmation link ───────────────────────── */

async function issueConfirmLink(actor: Actor, who: Who, id: string) {
  await rateLimit(`visit-link:${actor.userId}`, 40, 3600);
  const leadWhere: Prisma.LeadWhereInput = who.kind === "partner" ? { ownerPartnerId: who.partnerId, deletedAt: null } : staffLeadScope(actor);
  const v = await db.siteVisit.findFirst({ where: { id, lead: leadWhere }, select: { id: true, status: true, scheduledAt: true } });
  if (!v) throw notFound("Visit");
  if ((v.status !== "SCHEDULED" && v.status !== "RESCHEDULED") || !v.scheduledAt) throw conflict("A confirmation link is available once the visit is scheduled");
  const expiresAt = new Date(Math.min(Date.now() + LINK_MAX_DAYS * 86_400_000, v.scheduledAt.getTime() + 86_400_000));
  if (expiresAt.getTime() <= Date.now()) throw conflict("This visit time has passed");
  const token = randomBytes(24).toString("base64url");
  await db.siteVisit.update({ where: { id }, data: { confirmToken: hashToken(token), confirmTokenExpiresAt: expiresAt } });
  await db.visitEvent.create({ data: { visitId: id, kind: "link_issued", actorId: actor.userId } });
  return { path: `/visit/${token}`, expiresAt };
}

/** Public lookup. Returns first name and project only; null for unknown, malformed or expired tokens. */
export async function getVisitByToken(token: string) {
  if (!TOKEN_RE.test(token)) return null;
  const v = await db.siteVisit.findFirst({
    where: { confirmToken: hashToken(token), confirmTokenExpiresAt: { gt: new Date() } },
    select: { id: true, status: true, scheduledAt: true, lead: { select: { name: true } }, project: { select: { draft: true, publishedVersion: { select: { snapshot: true } } } } },
  });
  if (!v) return null;
  const confirmed = (await db.visitEvent.count({ where: { visitId: v.id, kind: "customer_confirmed" } })) > 0;
  return {
    firstName: v.lead.name.trim().split(/\s+/)[0] ?? "",
    projectName: parseSnapshot(v.project.publishedVersion?.snapshot)?.name ?? projectName(v.project.draft),
    status: v.status,
    scheduledAt: v.scheduledAt,
    confirmed,
  };
}

export async function confirmVisitByToken(token: string, ip: string): Promise<"confirmed" | "already" | "invalid" | "closed"> {
  await rateLimit(`visit-confirm:${ip}`, 20, 3600);
  if (!TOKEN_RE.test(token)) return "invalid";
  return db.$transaction(async (tx) => {
    const v = await tx.siteVisit.findFirst({
      where: { confirmToken: hashToken(token), confirmTokenExpiresAt: { gt: new Date() } },
      select: { id: true, status: true, leadId: true, lead: { select: { name: true, assignedToId: true } } },
    });
    if (!v) return "invalid";
    await lockVisit(tx, v.id);
    if (v.status !== "SCHEDULED" && v.status !== "RESCHEDULED") return "closed";
    if ((await tx.visitEvent.count({ where: { visitId: v.id, kind: "customer_confirmed" } })) > 0) return "already";
    await tx.visitEvent.create({ data: { visitId: v.id, kind: "customer_confirmed", note: "Confirmed via link" } });
    await notifyStaffOfVisit(tx, v.lead.assignedToId, `${v.lead.name} confirmed the site visit`, v.id, "customer_confirmed");
    return "confirmed";
  });
}

/* ───────────────────────── reads ───────────────────────── */

export async function listVisitsStaff(actor: Actor | null, opts: { status?: string; page?: number; pageSize?: number } = {}) {
  authorize(actor, "visit:manage");
  const status = VISIT_STATUSES.find((s) => s === opts.status);
  const pageSize = Math.min(Math.max(opts.pageSize ?? 25, 1), 100);
  const page = Math.max(opts.page ?? 1, 1);
  const where: Prisma.SiteVisitWhereInput = { lead: staffLeadScope(actor), ...(status ? { status } : {}) };
  const [total, rows] = await Promise.all([
    db.siteVisit.count({ where }),
    db.siteVisit.findMany({ where, select: visitSelect, orderBy: [{ scheduledAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }], skip: (page - 1) * pageSize, take: pageSize }),
  ]);
  return { items: rows.map(shape), total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function listPartnerVisits(actor: Actor | null, opts: { status?: string } = {}) {
  const partnerId = await requireApprovedPartner(actor);
  const status = VISIT_STATUSES.find((s) => s === opts.status);
  const rows = await db.siteVisit.findMany({
    where: { lead: { ownerPartnerId: partnerId, deletedAt: null }, ...(status ? { status } : {}) },
    select: visitSelect,
    orderBy: [{ scheduledAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }],
    take: 200,
  });
  return rows.map(shape);
}

export async function getPartnerVisit(actor: Actor | null, id: string) {
  const partnerId = await requireApprovedPartner(actor);
  const v = await db.siteVisit.findFirst({ where: { id, lead: { ownerPartnerId: partnerId, deletedAt: null } }, select: visitSelect });
  if (!v) throw notFound("Visit");
  return shape(v);
}

export async function getVisitStaff(actor: Actor | null, id: string) {
  authorize(actor, "visit:manage");
  const v = await db.siteVisit.findFirst({ where: { id, lead: staffLeadScope(actor) }, select: visitSelect });
  if (!v) throw notFound("Visit");
  return shape(v);
}

function authorizeVisitOrBooking(actor: Actor | null): asserts actor is Actor {
  if (can(actor, "visit:manage")) authorize(actor, "visit:manage");
  else authorize(actor, "booking:manage");
}

/** Published projects a visit or booking can be raised against; partners and staff only. */
export async function listProjectOptions(actor: Actor | null) {
  if (actor?.partnerId) await requireApprovedPartner(actor);
  else authorizeVisitOrBooking(actor);
  const rows = await db.project.findMany({
    where: { status: "PUBLISHED", deletedAt: null, publishedVersionId: { not: null } },
    select: { id: true, draft: true, publishedVersion: { select: { snapshot: true } } },
    orderBy: { publishedAt: "desc" },
    take: 300,
  });
  return rows.map((r) => ({ id: r.id, name: parseSnapshot(r.publishedVersion?.snapshot)?.name ?? projectName(r.draft) }));
}

/** Leads a staff member can raise a visit or booking for. */
export async function listLeadOptionsStaff(actor: Actor | null, q?: string) {
  authorizeVisitOrBooking(actor);
  const term = q?.trim();
  return db.lead.findMany({
    where: {
      ...staffLeadScope(actor),
      status: { notIn: ["LOST"] },
      ...(term ? { OR: [{ name: { contains: term, mode: "insensitive" } }, { phone: { contains: term.replace(/\D/g, "") || "~" } }] } : {}),
    },
    select: { id: true, name: true, status: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}

export async function listLeadOptionsPartner(actor: Actor | null) {
  const partnerId = await requireApprovedPartner(actor);
  return db.lead.findMany({
    where: { ownerPartnerId: partnerId, deletedAt: null, status: { notIn: ["LOST", "BOOKED"] }, ownershipExpiresAt: { gt: new Date() } },
    select: { id: true, name: true, status: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}

/* ───────────────────────── reminders (job) ───────────────────────── */

/** Notifies the lead owner and assignee about visits starting within the window. Idempotent per visit, time and recipient. */
export async function sendVisitReminders(now = new Date(), windowHours = 24) {
  const until = new Date(now.getTime() + windowHours * 3_600_000);
  const visits = await db.siteVisit.findMany({
    where: { status: { in: ["SCHEDULED", "RESCHEDULED"] }, scheduledAt: { gt: now, lte: until } },
    select: { id: true, scheduledAt: true, lead: { select: { name: true, assignedToId: true, ownerPartner: { select: { userId: true } } } } },
    take: 1000,
  });
  let created = 0;
  for (const v of visits) {
    const recipients = [
      { userId: v.lead.ownerPartner?.userId, href: "/partner/visits" },
      { userId: v.lead.assignedToId, href: "/admin/visits" },
    ];
    for (const r of recipients) {
      if (!r.userId) continue;
      const ok = await createNotification({
        userId: r.userId,
        kind: "visit.reminder",
        title: `Site visit reminder: ${v.lead.name}`,
        body: "A visit is coming up within 24 hours.",
        href: r.href,
        dedupeKey: `visit:${v.id}:${v.scheduledAt!.toISOString()}:remind:${r.userId}`,
      });
      if (ok) created++;
    }
  }
  return { scanned: visits.length, created };
}

export type { VisitStatusValue };
