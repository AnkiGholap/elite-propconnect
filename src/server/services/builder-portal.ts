import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { BookingStatus, UnitStatus, VisitStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { assertNotSelfApproval, authorize, ForbiddenError, UnauthorizedError, type Actor } from "@/server/permissions";
import { HttpError, conflict, notFound } from "@/server/security/api";
import { rateLimit } from "@/server/security/rate-limit";
import { createNotification, notifyRoles } from "@/server/services/notifications";
import { actOnBookingStaff } from "@/server/services/bookings";
import { changeUnitStatus, updateUnit } from "@/server/services/inventory";
import { saveDraft, type Ctx } from "@/server/services/projects";
import { normalizeDraft, type DraftInput } from "@/features/projects/draft";
import { projectDraftSchema, toPublicSnapshot } from "@/features/projects/schema";
import { projectName } from "@/features/bookings/labels";
import { firstNameOf, maskPhone } from "@/features/builder-portal/mask";
import {
  KIND_LABEL,
  MILESTONE_LABEL,
  REQUEST_KINDS,
  REQUEST_STATUSES,
  builderBookingActionSchema,
  builderVisitOutcomeSchema,
  inventoryRequestSchema,
  milestoneRequestSchema,
  projectUpdateRequestSchema,
  reviewDecisionSchema,
  storedPayloadSchemas,
  type ProjectUpdatePayload,
  type RequestKind,
  type RequestStatus,
} from "@/features/builder-portal/schema";

/**
 * Builder portal service (invitation-only BUILDER_USER accounts) plus the staff-side review of their requests.
 *
 * Scope: every read and write is constrained by actor.builderOrgIds -> active BuilderProfile -> Project. Rows outside that
 * chain answer 404 (never 403), so another builder's ids cannot be probed. Buyer identity is reduced to first name and a masked
 * phone in this layer; no function here selects email, full phone, notes, or lead ids.
 *
 * Builders never write projects or units. They file BuilderChangeRequest rows; staff approve them and the approval is applied
 * through the existing projects/inventory services under the reviewer's own identity and permissions. The request is claimed
 * atomically (PENDING -> APPROVED) before the change is applied and returned to PENDING if the apply fails, so two reviewers can
 * never apply the same request. Milestone requests apply inside the same transaction as the claim.
 *
 * Booking confirmation: the builder is the confirming authority (manual confirmation per the brief). After verifying the booking
 * belongs to the actor's builder organisation, the existing confirm/reject transition is delegated to the booking service with a
 * narrowly constructed operations actor that carries the builder's own user id, so the booking event, unit release, claim creation
 * and audit trail attribute the decision to the builder user, and a dedicated builder.booking.* audit entry is written.
 */

type Tx = Prisma.TransactionClient;
const PAGE = 50;

/* ───────────────────────── scope ───────────────────────── */

export type BuilderScope = { builderIds: string[]; builderNames: string[]; projectWhere: Prisma.ProjectWhereInput };

export async function builderScope(actor: Actor | null): Promise<BuilderScope> {
  if (!actor) throw new UnauthorizedError();
  if (!actor.roles.includes("BUILDER_USER") || actor.builderOrgIds.length === 0) throw new ForbiddenError("Builder access required");
  const profiles = await db.builderProfile.findMany({
    where: { organizationId: { in: actor.builderOrgIds }, active: true, organization: { active: true } },
    select: { id: true, name: true },
  });
  if (profiles.length === 0) throw new ForbiddenError("This builder account is not active");
  const builderIds = profiles.map((p) => p.id);
  return { builderIds, builderNames: profiles.map((p) => p.name), projectWhere: { builderId: { in: builderIds }, deletedAt: null } };
}

const scopedProject = (s: BuilderScope, id: string) => ({ ...s.projectWhere, id });
const projectIdsOf = async (s: BuilderScope) => (await db.project.findMany({ where: s.projectWhere, select: { id: true } })).map((p) => p.id);

const kindOk = (k: string): k is RequestKind => (REQUEST_KINDS as readonly string[]).includes(k);
const statusOk = (s: string | undefined): s is RequestStatus => !!s && (REQUEST_STATUSES as readonly string[]).includes(s);

/* ───────────────────────── views ───────────────────────── */

const num = (v: bigint | null) => (v === null ? null : Number(v));

const requestSelect = {
  id: true, builderId: true, projectId: true, kind: true, payload: true, status: true, requestedById: true,
  reviewedById: true, reviewNote: true, reviewedAt: true, createdAt: true,
} satisfies Prisma.BuilderChangeRequestSelect;
type RequestRow = Prisma.BuilderChangeRequestGetPayload<{ select: typeof requestSelect }>;

function summarize(kind: string, payload: unknown): string {
  if (!kindOk(kind)) return "Request";
  const parsed = storedPayloadSchemas[kind].safeParse(payload);
  if (!parsed.success) return KIND_LABEL[kind];
  const p = parsed.data as Record<string, unknown>;
  switch (kind) {
    case "PROJECT_UPDATE":
      return `Update ${Object.keys(p.changes as object).join(", ")}`;
    case "INVENTORY_STATUS":
      return `Unit ${p.unitCode}: ${String(p.fromStatus).toLowerCase()} to ${String(p.status).toLowerCase()}`;
    case "UNIT_PRICE":
      return `Unit ${p.unitCode}: price change`;
    default:
      return `${MILESTONE_LABEL[p.milestone as keyof typeof MILESTONE_LABEL]} on booking ${p.bookingReference}`;
  }
}

async function projectNames(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db.project.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, draft: true } });
  return new Map(rows.map((r) => [r.id, projectName(r.draft)]));
}

export type BuilderRequestView = Awaited<ReturnType<typeof shapeRequests>>[number];

async function shapeRequests(rows: RequestRow[]) {
  const names = await projectNames(rows.map((r) => r.projectId));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as RequestKind,
    kindLabel: kindOk(r.kind) ? KIND_LABEL[r.kind] : r.kind,
    status: r.status as RequestStatus,
    projectId: r.projectId,
    projectName: names.get(r.projectId) ?? "Project",
    summary: summarize(r.kind, r.payload),
    reviewNote: r.status === "REJECTED" ? r.reviewNote : null,
    createdAt: r.createdAt,
    reviewedAt: r.reviewedAt,
  }));
}

/* ───────────────────────── dashboard ───────────────────────── */

export async function builderDashboard(actor: Actor | null) {
  const s = await builderScope(actor);
  const now = new Date();
  const ids = await projectIdsOf(s);
  const inProjects = { in: ids };
  const [leads, upcoming, held, pending, rejected, visitsDue, units, claims] = await Promise.all([
    db.lead.count({ where: { deletedAt: null, OR: [{ interests: { some: { projectId: inProjects } } }, { visits: { some: { projectId: inProjects } } }, { bookings: { some: { projectId: inProjects } } }] } }),
    db.siteVisit.count({ where: { projectId: inProjects, status: { in: ["SCHEDULED", "RESCHEDULED"] }, scheduledAt: { gte: now } } }),
    db.booking.findMany({
      where: { projectId: inProjects, status: "HELD" },
      select: { id: true, reference: true, holdExpiresAt: true, project: { select: { draft: true } } },
      orderBy: { holdExpiresAt: { sort: "asc", nulls: "last" } },
      take: 20,
    }),
    db.builderChangeRequest.count({ where: { builderId: { in: s.builderIds }, status: "PENDING" } }),
    db.builderChangeRequest.findMany({ where: { builderId: { in: s.builderIds }, status: "REJECTED" }, select: requestSelect, orderBy: { reviewedAt: "desc" }, take: 5 }),
    db.siteVisit.findMany({
      where: { projectId: inProjects, status: { in: ["SCHEDULED", "RESCHEDULED"] }, scheduledAt: { lt: now }, events: { none: { kind: "builder_outcome" } } },
      select: { id: true, scheduledAt: true, lead: { select: { name: true } }, project: { select: { draft: true } } },
      orderBy: { scheduledAt: "asc" },
      take: 20,
    }),
    db.unit.groupBy({ by: ["status"], where: { projectId: inProjects }, _count: { _all: true } }),
    db.commissionClaim.count({ where: { booking: { projectId: inProjects }, status: { in: ["DRAFT", "SUBMITTED"] } } }),
  ]);
  const unitCounts: Record<string, number> = { AVAILABLE: 0, HOLD: 0, BOOKED: 0, UNAVAILABLE: 0 };
  for (const g of units) unitCounts[g.status] = g._count._all;
  return {
    builderNames: s.builderNames,
    counts: { projects: ids.length, leads, upcomingVisits: upcoming, bookingsAwaiting: held.length, pendingRequests: pending, openClaims: claims },
    unitCounts,
    bookingsToConfirm: held.map((b) => ({ id: b.id, reference: b.reference, projectName: projectName(b.project.draft), holdExpiresAt: b.holdExpiresAt })),
    visitsToClose: visitsDue.map((v) => ({ id: v.id, firstName: firstNameOf(v.lead.name), projectName: projectName(v.project.draft), scheduledAt: v.scheduledAt })),
    rejectedRequests: await shapeRequests(rejected),
  };
}

/* ───────────────────────── projects ───────────────────────── */

export async function listBuilderProjects(actor: Actor | null) {
  const s = await builderScope(actor);
  const rows = await db.project.findMany({
    where: s.projectWhere,
    orderBy: { updatedAt: "desc" },
    take: 200,
    select: { id: true, status: true, draft: true, publishedAt: true, publishedVersionId: true, updatedAt: true, builder: { select: { name: true } }, _count: { select: { units: true } } },
  });
  const pending = await db.builderChangeRequest.groupBy({ by: ["projectId"], where: { builderId: { in: s.builderIds }, status: "PENDING" }, _count: { _all: true } });
  const pendingBy = new Map(pending.map((p) => [p.projectId, p._count._all]));
  return rows.map((p) => {
    const d = p.draft as { location?: { city?: string; locality?: string } } | null;
    return {
      id: p.id,
      name: projectName(p.draft),
      builderName: p.builder.name,
      status: p.status,
      live: !!p.publishedVersionId,
      publishedAt: p.publishedAt,
      city: d?.location?.city ?? null,
      locality: d?.location?.locality ?? null,
      units: p._count.units,
      pendingRequests: pendingBy.get(p.id) ?? 0,
    };
  });
}

function editableFields(d: DraftInput) {
  return {
    description: d.description,
    tagline: d.tagline,
    possessionDate: d.possessionDate,
    constructionStatus: d.constructionStatus,
    amenities: d.amenities,
    configurations: d.configurations.map((c) => ({ label: c.label, type: c.type, priceMinPaise: c.priceMinPaise, priceMaxPaise: c.priceMaxPaise })),
  };
}

export type BuilderProjectDetail = Awaited<ReturnType<typeof getBuilderProject>>;

export async function getBuilderProject(actor: Actor | null, id: string) {
  const s = await builderScope(actor);
  const p = await db.project.findFirst({
    where: scopedProject(s, id),
    select: { id: true, status: true, draft: true, publishedAt: true, builder: { select: { name: true } }, publishedVersion: { select: { number: true, snapshot: true } } },
  });
  if (!p) throw notFound("Project");
  const parsed = p.publishedVersion ? projectDraftSchema.safeParse(p.publishedVersion.snapshot) : null;
  const [units, requests] = await Promise.all([
    db.unit.groupBy({ by: ["status"], where: { projectId: id }, _count: { _all: true } }),
    db.builderChangeRequest.findMany({ where: { projectId: id, builderId: { in: s.builderIds } }, select: requestSelect, orderBy: { createdAt: "desc" }, take: 10 }),
  ]);
  const unitCounts: Record<string, number> = { AVAILABLE: 0, HOLD: 0, BOOKED: 0, UNAVAILABLE: 0 };
  for (const g of units) unitCounts[g.status] = g._count._all;
  const draftParsed = (() => {
    try {
      return normalizeDraft(p.draft);
    } catch {
      return null;
    }
  })();
  return {
    id: p.id,
    name: projectName(p.draft),
    builderName: p.builder.name,
    status: p.status,
    live: !!p.publishedVersion,
    publishedAt: p.publishedAt,
    publishedVersion: p.publishedVersion?.number ?? null,
    published: parsed?.success ? toPublicSnapshot(parsed.data) : null,
    editable: draftParsed ? editableFields(draftParsed) : null,
    unitCounts,
    requests: await shapeRequests(requests),
  };
}

/* ───────────────────────── inventory ───────────────────────── */

export type BuilderUnitQuery = { status?: string; q?: string; page?: number };

export async function listBuilderUnits(actor: Actor | null, projectId: string, query: BuilderUnitQuery = {}) {
  const s = await builderScope(actor);
  const project = await db.project.findFirst({ where: scopedProject(s, projectId), select: { id: true, draft: true } });
  if (!project) throw notFound("Project");
  const status = (["AVAILABLE", "HOLD", "BOOKED", "UNAVAILABLE"] as const).find((x) => x === query.status);
  const q = query.q?.trim().slice(0, 40);
  const page = Math.max(query.page ?? 1, 1);
  const where: Prisma.UnitWhereInput = { projectId, ...(status ? { status } : {}), ...(q ? { code: { contains: q, mode: "insensitive" } } : {}) };
  const [total, rows, pending] = await Promise.all([
    db.unit.count({ where }),
    db.unit.findMany({
      where,
      orderBy: { code: "asc" },
      skip: (page - 1) * PAGE,
      take: PAGE,
      select: { id: true, code: true, status: true, pricePaise: true, version: true, statusUpdatedAt: true, tower: { select: { name: true } }, floor: { select: { number: true } }, configuration: { select: { label: true } } },
    }),
    db.builderChangeRequest.findMany({ where: { projectId, status: "PENDING", kind: { in: ["INVENTORY_STATUS", "UNIT_PRICE"] } }, select: { kind: true, payload: true } }),
  ]);
  const pendingUnits = new Set(pending.map((r) => (r.payload as { unitId?: string }).unitId).filter(Boolean));
  return {
    projectName: projectName(project.draft),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / PAGE)),
    items: rows.map((u) => ({
      id: u.id,
      code: u.code,
      status: u.status,
      pricePaise: num(u.pricePaise),
      statusUpdatedAt: u.statusUpdatedAt,
      tower: u.tower?.name ?? null,
      floor: u.floor?.number ?? null,
      configuration: u.configuration?.label ?? null,
      hasPendingRequest: pendingUnits.has(u.id),
    })),
  };
}

/* ───────────────────────── change requests (builder side) ───────────────────────── */

async function fileRequest(
  tx: Tx,
  actor: Actor,
  p: { projectId: string; builderId: string; kind: RequestKind; payload: Prisma.InputJsonValue; ctx: Ctx; notify: { roles: ("OPERATIONS_ADMIN" | "SUPER_ADMIN" | "FINANCE_APPROVER")[]; title: string } },
) {
  const created = await tx.builderChangeRequest.create({
    data: { builderId: p.builderId, projectId: p.projectId, kind: p.kind, payload: p.payload, requestedById: actor.userId },
    select: { id: true },
  });
  await audit({ actorId: actor.userId, action: "builder.request.create", resource: "builder_change_request", resourceId: created.id, meta: { kind: p.kind, projectId: p.projectId }, requestId: p.ctx.requestId, ip: p.ctx.ip }, tx);
  await notifyRoles(p.notify.roles, { kind: "builder.request", title: p.notify.title, href: `/admin/builder-requests/${created.id}`, dedupeKey: `builder-request:${created.id}:new` }, tx);
  return created;
}

const STAFF_REVIEWERS = ["OPERATIONS_ADMIN", "SUPER_ADMIN"] as const;

async function throttle(actor: Actor) {
  await rateLimit(`builder-request:${actor.userId}`, 60, 3600);
}

export async function submitProjectUpdate(actor: Actor | null, projectId: string, raw: unknown, ctx: Ctx = {}) {
  const s = await builderScope(actor);
  const input = projectUpdateRequestSchema.parse(raw);
  await throttle(actor!);
  const project = await db.project.findFirst({ where: scopedProject(s, projectId), select: { id: true, builderId: true, draft: true, status: true } });
  if (!project) throw notFound("Project");
  if (project.status === "ARCHIVED") throw conflict("Archived projects cannot be updated");
  const draft = normalizeDraft(project.draft);
  const labels = new Set(draft.configurations.map((c) => c.label.trim().toLowerCase()));
  for (const c of input.changes.configurations ?? []) {
    if (!labels.has(c.label.trim().toLowerCase())) throw new HttpError(422, "validation_error", `Configuration "${c.label}" does not exist on this project`, { configurations: `Unknown configuration "${c.label}"` });
  }
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`builder-req:project:${projectId}`}, 0))`;
    const open = await tx.builderChangeRequest.count({ where: { projectId, kind: "PROJECT_UPDATE", status: "PENDING" } });
    if (open > 0) throw conflict("An update for this project is already waiting for review");
    return fileRequest(tx, actor!, {
      projectId,
      builderId: project.builderId,
      kind: "PROJECT_UPDATE",
      payload: input as unknown as Prisma.InputJsonValue,
      ctx,
      notify: { roles: [...STAFF_REVIEWERS], title: `Project update proposed for ${projectName(project.draft)}` },
    });
  });
}

export async function submitInventoryRequest(actor: Actor | null, projectId: string, raw: unknown, ctx: Ctx = {}) {
  const s = await builderScope(actor);
  const input = inventoryRequestSchema.parse(raw);
  await throttle(actor!);
  const unit = await db.unit.findFirst({
    where: { id: input.unitId, projectId, project: s.projectWhere },
    select: { id: true, code: true, status: true, pricePaise: true, version: true, project: { select: { builderId: true, status: true, draft: true } } },
  });
  if (!unit) throw notFound("Unit");
  if (unit.project.status === "ARCHIVED") throw conflict("Archived projects have read-only inventory");
  const payload =
    input.kind === "INVENTORY_STATUS"
      ? (() => {
          if (unit.status === input.status) throw new HttpError(422, "validation_error", `Unit is already ${input.status.toLowerCase()}`, { status: "Choose a different status" });
          return { unitId: unit.id, unitCode: unit.code, status: input.status, fromStatus: unit.status, expectedVersion: unit.version, reason: input.reason };
        })()
      : (() => {
          if (unit.pricePaise !== null && Number(unit.pricePaise) === input.pricePaise) throw new HttpError(422, "validation_error", "This is already the current price", { pricePaise: "Enter a different price" });
          return { unitId: unit.id, unitCode: unit.code, pricePaise: input.pricePaise, fromPricePaise: num(unit.pricePaise), expectedVersion: unit.version, reason: input.reason };
        })();
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`builder-req:unit:${unit.id}`}, 0))`;
    const open = await tx.builderChangeRequest.count({ where: { kind: input.kind, status: "PENDING", payload: { path: ["unitId"], equals: unit.id } } });
    if (open > 0) throw conflict("A request of this type for this unit is already waiting for review");
    return fileRequest(tx, actor!, {
      projectId,
      builderId: unit.project.builderId,
      kind: input.kind,
      payload,
      ctx,
      notify: { roles: [...STAFF_REVIEWERS], title: `${KIND_LABEL[input.kind]} requested for unit ${unit.code}` },
    });
  });
}

export async function listBuilderRequests(actor: Actor | null, opts: { status?: string } = {}) {
  const s = await builderScope(actor);
  const rows = await db.builderChangeRequest.findMany({
    where: { builderId: { in: s.builderIds }, ...(statusOk(opts.status) ? { status: opts.status } : {}) },
    select: requestSelect,
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return shapeRequests(rows);
}

/* ───────────────────────── bookings ───────────────────────── */

const bookingStatuses: BookingStatus[] = ["REQUESTED", "HELD", "BUILDER_CONFIRMED", "CANCELLED", "EXPIRED", "REJECTED"];

export async function listBuilderBookings(actor: Actor | null, opts: { status?: string } = {}) {
  const s = await builderScope(actor);
  const status = bookingStatuses.find((x) => x === opts.status);
  const rows = await db.booking.findMany({
    where: { project: s.projectWhere, ...(status ? { status } : {}) },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 200,
    select: {
      id: true, reference: true, status: true, holdExpiresAt: true, agreedPricePaise: true, confirmedAt: true, createdAt: true,
      lead: { select: { name: true, phone: true } },
      project: { select: { id: true, draft: true } },
      unit: { select: { code: true } },
      events: { where: { kind: { in: ["confirmed", "rejected", "builder_milestone"] } }, select: { kind: true, note: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 10 },
    },
  });
  const now = Date.now();
  return rows.map((b) => ({
    id: b.id,
    reference: b.reference,
    status: b.status,
    holdExpiresAt: b.holdExpiresAt,
    canAct: b.status === "HELD" && (!b.holdExpiresAt || b.holdExpiresAt.getTime() > now),
    holdLapsed: b.status === "HELD" && !!b.holdExpiresAt && b.holdExpiresAt.getTime() <= now,
    agreedPricePaise: num(b.agreedPricePaise),
    confirmedAt: b.confirmedAt,
    createdAt: b.createdAt,
    buyer: { firstName: firstNameOf(b.lead.name), phone: maskPhone(b.lead.phone) },
    projectId: b.project.id,
    projectName: projectName(b.project.draft),
    unitCode: b.unit?.code ?? null,
    builderReference: b.events.find((e) => e.kind === "confirmed")?.note ?? null,
    milestones: b.events.filter((e) => e.kind === "builder_milestone").map((e) => ({ note: e.note, at: e.createdAt })),
  }));
}
export type BuilderBookingView = Awaited<ReturnType<typeof listBuilderBookings>>[number];

async function scopedBooking(s: BuilderScope, id: string) {
  const b = await db.booking.findFirst({ where: { id, project: s.projectWhere }, select: { id: true, reference: true, status: true, projectId: true, project: { select: { builderId: true, draft: true } } } });
  if (!b) throw notFound("Booking");
  return b;
}

export async function actOnBuilderBooking(actor: Actor | null, id: string, raw: unknown, ctx: Ctx = {}) {
  const s = await builderScope(actor);
  const input = builderBookingActionSchema.parse(raw);
  await rateLimit(`builder-booking:${actor!.userId}`, 120, 3600);
  const b = await scopedBooking(s, id);
  if (b.status !== "HELD") throw conflict("Only a held booking can be confirmed or rejected");
  const delegate: Actor = { userId: actor!.userId, roles: ["OPERATIONS_ADMIN"], builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: true };
  const result = await actOnBookingStaff(
    delegate,
    id,
    input.action === "confirm" ? { action: "confirm", confirmationReference: input.confirmationReference, note: input.note } : { action: "reject", reason: input.reason },
    ctx,
  );
  await audit({ actorId: actor!.userId, action: `builder.booking.${input.action}`, resource: "booking", resourceId: id, meta: { reference: b.reference, builderId: b.project.builderId }, requestId: ctx.requestId, ip: ctx.ip });
  return result;
}

export async function submitMilestone(actor: Actor | null, bookingId: string, raw: unknown, ctx: Ctx = {}) {
  const s = await builderScope(actor);
  const input = milestoneRequestSchema.parse(raw);
  await throttle(actor!);
  const occurred = new Date(`${input.occurredOn}T00:00:00.000Z`);
  if (Number.isNaN(occurred.getTime()) || occurred.getTime() > Date.now() + 86_400_000) throw new HttpError(422, "validation_error", "The milestone date cannot be in the future", { occurredOn: "Choose a date that has passed" });
  const b = await scopedBooking(s, bookingId);
  if (b.status !== "BUILDER_CONFIRMED") throw conflict("Milestones can be reported only for confirmed bookings");
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`builder-req:milestone:${bookingId}`}, 0))`;
    const open = await tx.builderChangeRequest.count({
      where: { kind: "COMMISSION_MILESTONE", payload: { path: ["bookingId"], equals: bookingId }, OR: [{ status: "PENDING" }, { status: "APPROVED", payload: { path: ["milestone"], equals: input.milestone } }] },
    });
    if (open > 0) throw conflict("This milestone is already reported or waiting for finance review");
    return fileRequest(tx, actor!, {
      projectId: b.projectId,
      builderId: b.project.builderId,
      kind: "COMMISSION_MILESTONE",
      payload: { bookingId, bookingReference: b.reference, milestone: input.milestone, occurredOn: input.occurredOn, ...(input.note ? { note: input.note } : {}) },
      ctx,
      notify: { roles: ["FINANCE_APPROVER", "SUPER_ADMIN"], title: `${MILESTONE_LABEL[input.milestone]} reported for booking ${b.reference}` },
    });
  });
}

/* ───────────────────────── commission claims (anonymised) ───────────────────────── */

export async function listBuilderClaims(actor: Actor | null) {
  const s = await builderScope(actor);
  const rows = await db.commissionClaim.findMany({
    where: { booking: { project: s.projectWhere } },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, partnerId: true, status: true, amountPaise: true, createdAt: true, updatedAt: true, booking: { select: { reference: true, project: { select: { draft: true } }, unit: { select: { code: true } } } } },
  });
  const labels = new Map([...new Set(rows.map((r) => r.partnerId))].sort().map((id, i) => [id, `Channel partner ${i + 1}`]));
  return rows.map((c) => ({
    id: c.id,
    status: c.status,
    amountPaise: Number(c.amountPaise),
    partnerLabel: labels.get(c.partnerId)!,
    bookingReference: c.booking.reference,
    projectName: projectName(c.booking.project.draft),
    unitCode: c.booking.unit?.code ?? null,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  }));
}

/* ───────────────────────── visits ───────────────────────── */

const visitStatuses: VisitStatus[] = ["REQUESTED", "SCHEDULED", "RESCHEDULED", "CANCELLED", "COMPLETED", "NO_SHOW"];

export async function listBuilderVisits(actor: Actor | null, opts: { status?: string } = {}) {
  const s = await builderScope(actor);
  const status = visitStatuses.find((x) => x === opts.status);
  const rows = await db.siteVisit.findMany({
    where: { project: s.projectWhere, ...(status ? { status } : {}) },
    orderBy: [{ scheduledAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
    take: 200,
    select: {
      id: true, status: true, scheduledAt: true,
      lead: { select: { name: true } },
      project: { select: { draft: true } },
      events: { where: { kind: "builder_outcome" }, select: { note: true, createdAt: true }, take: 1 },
    },
  });
  const now = Date.now();
  return rows.map((v) => {
    const reported = v.events[0] ?? null;
    return {
      id: v.id,
      status: v.status,
      scheduledAt: v.scheduledAt,
      firstName: firstNameOf(v.lead.name),
      projectName: projectName(v.project.draft),
      reportedOutcome: reported ? { text: reported.note, at: reported.createdAt } : null,
      canReport: (v.status === "SCHEDULED" || v.status === "RESCHEDULED") && !!v.scheduledAt && v.scheduledAt.getTime() <= now && !reported,
      upcoming: !!v.scheduledAt && v.scheduledAt.getTime() > now,
    };
  });
}
export type BuilderVisitView = Awaited<ReturnType<typeof listBuilderVisits>>[number];

/** Records the builder's account of the visit outcome for staff to act on; the visit status itself stays staff-controlled. */
export async function reportVisitOutcome(actor: Actor | null, visitId: string, raw: unknown, ctx: Ctx = {}) {
  const s = await builderScope(actor);
  const input = builderVisitOutcomeSchema.parse(raw);
  await rateLimit(`builder-visit:${actor!.userId}`, 120, 3600);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`visit:${visitId}`}, 0))`;
    const v = await tx.siteVisit.findFirst({
      where: { id: visitId, project: s.projectWhere },
      select: { id: true, status: true, scheduledAt: true, lead: { select: { name: true, assignedToId: true } }, events: { where: { kind: "builder_outcome" }, select: { id: true }, take: 1 } },
    });
    if (!v) throw notFound("Visit");
    if (v.status !== "SCHEDULED" && v.status !== "RESCHEDULED") throw conflict("Only a scheduled visit can have an outcome reported");
    if (!v.scheduledAt || v.scheduledAt.getTime() > Date.now()) throw conflict("An outcome can be reported once the visit time has passed");
    if (v.events.length > 0) throw conflict("An outcome was already reported for this visit");
    const text = `${input.outcome === "COMPLETED" ? "Completed" : "No-show"}${input.note ? `: ${input.note}` : ""}`;
    await tx.visitEvent.create({ data: { visitId, kind: "builder_outcome", actorId: actor!.userId, note: text } });
    await audit({ actorId: actor!.userId, action: "builder.visit.outcome", resource: "visit", resourceId: visitId, meta: { outcome: input.outcome }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    await notifyRoles(["SALES_MANAGER", "OPERATIONS_ADMIN"], { kind: "visit.update", title: `Builder reports ${input.outcome === "COMPLETED" ? "a completed visit" : "a no-show"} for ${v.lead.name}`, href: "/admin/visits", dedupeKey: `visit:${visitId}:builder_outcome` }, tx);
    if (v.lead.assignedToId) {
      await createNotification({ userId: v.lead.assignedToId, kind: "visit.update", title: `Builder reports ${input.outcome === "COMPLETED" ? "a completed visit" : "a no-show"} for ${v.lead.name}`, href: "/admin/visits", dedupeKey: `visit:${visitId}:builder_outcome` }, tx);
    }
    return { id: visitId, reported: text };
  });
}

/* ───────────────────────── leads (masked) ───────────────────────── */

export async function listBuilderLeads(actor: Actor | null) {
  const s = await builderScope(actor);
  const ids = await projectIdsOf(s);
  const leadSelect = { name: true, phone: true, status: true, createdAt: true } as const;
  const [interests, visits, bookings] = await Promise.all([
    db.leadProjectInterest.findMany({ where: { projectId: { in: ids }, lead: { deletedAt: null } }, select: { leadId: true, projectId: true, lead: { select: leadSelect } }, orderBy: { createdAt: "desc" }, take: 300 }),
    db.siteVisit.findMany({ where: { projectId: { in: ids }, lead: { deletedAt: null } }, select: { leadId: true, projectId: true, lead: { select: leadSelect } }, orderBy: { createdAt: "desc" }, take: 300 }),
    db.booking.findMany({ where: { projectId: { in: ids }, lead: { deletedAt: null } }, select: { leadId: true, projectId: true, lead: { select: leadSelect } }, orderBy: { createdAt: "desc" }, take: 300 }),
  ]);
  const merged = new Map<string, (typeof interests)[number]>();
  for (const r of [...interests, ...visits, ...bookings]) if (!merged.has(`${r.leadId}:${r.projectId}`)) merged.set(`${r.leadId}:${r.projectId}`, r);
  const names = await projectNames([...merged.values()].map((r) => r.projectId));
  return [...merged.values()]
    .sort((a, b) => b.lead.createdAt.getTime() - a.lead.createdAt.getTime())
    .slice(0, 300)
    .map((r, i) => ({ key: String(i), firstName: firstNameOf(r.lead.name), phone: maskPhone(r.lead.phone), projectName: names.get(r.projectId) ?? "Project", stage: r.lead.status, referredAt: r.lead.createdAt }));
}

/* ═════════════════════════ staff review ═════════════════════════ */

function reviewPermissionFor(actor: Actor | null, kind: RequestKind): asserts actor is Actor {
  if (kind === "COMMISSION_MILESTONE") {
    authorize(actor, "finance:read");
    authorize(actor, "commission:claim:approve");
  } else authorize(actor, "project:review");
}

function reviewableKinds(actor: Actor): RequestKind[] {
  return REQUEST_KINDS.filter((k) => {
    try {
      reviewPermissionFor(actor, k);
      return true;
    } catch {
      return false;
    }
  });
}

export async function listBuilderRequestsAdmin(actor: Actor | null, opts: { status?: string; kind?: string; builderId?: string; page?: number } = {}) {
  if (!actor) throw new UnauthorizedError();
  const kinds = reviewableKinds(actor);
  if (kinds.length === 0) throw new ForbiddenError();
  const kind = REQUEST_KINDS.find((k) => k === opts.kind);
  const where: Prisma.BuilderChangeRequestWhereInput = {
    kind: { in: kind && kinds.includes(kind) ? [kind] : kinds },
    ...(statusOk(opts.status) ? { status: opts.status } : {}),
    ...(opts.builderId ? { builderId: opts.builderId } : {}),
  };
  const page = Math.max(opts.page ?? 1, 1);
  const [total, rows, builders] = await Promise.all([
    db.builderChangeRequest.count({ where }),
    db.builderChangeRequest.findMany({ where, select: requestSelect, orderBy: [{ status: "desc" }, { createdAt: "desc" }], skip: (page - 1) * PAGE, take: PAGE }),
    db.builderProfile.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" }, take: 300 }),
  ]);
  const shaped = await shapeRequests(rows);
  const builderName = new Map(builders.map((b) => [b.id, b.name]));
  const requesters = new Map((await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.requestedById))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return {
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / PAGE)),
    builders,
    kinds,
    items: shaped.map((r, i) => ({ ...r, builderName: builderName.get(rows[i]!.builderId) ?? "Builder", requestedBy: requesters.get(rows[i]!.requestedById) ?? "Builder user", reviewNote: rows[i]!.reviewNote })),
  };
}

export type DiffRow = { label: string; from: string | null; to: string };
const money = (p: number | null) => (p === null ? "Not set" : `₹${new Intl.NumberFormat("en-IN").format(p / 100)}`);
const list = (v: string[]) => (v.length ? v.join(", ") : "None");

async function buildDiff(req: RequestRow): Promise<{ rows: DiffRow[]; stale: string | null; reason: string | null }> {
  if (!kindOk(req.kind)) return { rows: [], stale: null, reason: null };
  const parsed = storedPayloadSchemas[req.kind].safeParse(req.payload);
  if (!parsed.success) return { rows: [], stale: "The stored request could not be read", reason: null };

  if (req.kind === "PROJECT_UPDATE") {
    const { changes, reason } = parsed.data as { changes: ProjectUpdatePayload; reason?: string };
    const project = await db.project.findUnique({ where: { id: req.projectId }, select: { draft: true } });
    let current: DraftInput | null = null;
    try {
      current = project ? normalizeDraft(project.draft) : null;
    } catch {
      current = null;
    }
    const rows: DiffRow[] = [];
    if (changes.tagline !== undefined) rows.push({ label: "Tagline", from: current?.tagline ?? null, to: changes.tagline || "Empty" });
    if (changes.description !== undefined) rows.push({ label: "Description", from: current?.description ?? null, to: changes.description || "Empty" });
    if (changes.possessionDate !== undefined) rows.push({ label: "Possession", from: current?.possessionDate ?? "Not set", to: changes.possessionDate ?? "Not set" });
    if (changes.constructionStatus !== undefined) rows.push({ label: "Construction status", from: current?.constructionStatus ?? null, to: changes.constructionStatus });
    if (changes.amenities !== undefined) rows.push({ label: "Amenities", from: current ? list(current.amenities) : null, to: list(changes.amenities) });
    for (const c of changes.configurations ?? []) {
      const cur = current?.configurations.find((x) => x.label.trim().toLowerCase() === c.label.trim().toLowerCase());
      rows.push({
        label: `Price range: ${c.label}`,
        from: cur ? `${money(cur.priceMinPaise)} to ${money(cur.priceMaxPaise)}` : "Configuration no longer exists",
        to: `${money(c.priceMinPaise)} to ${money(c.priceMaxPaise)}`,
      });
    }
    return { rows, stale: null, reason: reason ?? null };
  }

  if (req.kind === "INVENTORY_STATUS" || req.kind === "UNIT_PRICE") {
    const p = parsed.data as { unitId: string; unitCode: string; expectedVersion: number; reason: string; status?: string; fromStatus?: string; pricePaise?: number; fromPricePaise?: number | null };
    const unit = await db.unit.findUnique({ where: { id: p.unitId }, select: { version: true, status: true, pricePaise: true } });
    const stale = !unit ? "This unit no longer exists" : unit.version !== p.expectedVersion ? "The unit was changed after this request was filed. Approving will fail; reject it and ask the builder to resubmit." : null;
    const rows: DiffRow[] =
      req.kind === "INVENTORY_STATUS"
        ? [{ label: `Unit ${p.unitCode}: status`, from: unit?.status ?? p.fromStatus ?? null, to: p.status! }]
        : [{ label: `Unit ${p.unitCode}: price`, from: money(unit ? num(unit.pricePaise) : (p.fromPricePaise ?? null)), to: money(p.pricePaise!) }];
    return { rows, stale, reason: p.reason };
  }

  const p = parsed.data as { bookingId: string; bookingReference: string; milestone: keyof typeof MILESTONE_LABEL; occurredOn: string; note?: string };
  const claims = await db.commissionClaim.findMany({ where: { bookingId: p.bookingId }, select: { status: true } });
  return {
    rows: [
      { label: "Booking", from: null, to: p.bookingReference },
      { label: "Milestone", from: null, to: MILESTONE_LABEL[p.milestone] },
      { label: "Date reached", from: null, to: p.occurredOn },
      { label: "Claim status", from: null, to: claims.length ? claims.map((c) => c.status.toLowerCase()).join(", ") : "No claim exists for this booking" },
    ],
    stale: null,
    reason: p.note ?? null,
  };
}

export async function getBuilderRequestAdmin(actor: Actor | null, id: string) {
  if (!actor) throw new UnauthorizedError();
  const req = await db.builderChangeRequest.findUnique({ where: { id }, select: requestSelect });
  if (!req) throw notFound("Request");
  if (!kindOk(req.kind)) throw notFound("Request");
  reviewPermissionFor(actor, req.kind);
  const [diff, [shaped], builder, users] = await Promise.all([
    buildDiff(req),
    shapeRequests([req]),
    db.builderProfile.findUnique({ where: { id: req.builderId }, select: { name: true } }),
    db.user.findMany({ where: { id: { in: [req.requestedById, ...(req.reviewedById ? [req.reviewedById] : [])] } }, select: { id: true, name: true } }),
  ]);
  const name = new Map(users.map((u) => [u.id, u.name]));
  return {
    ...shaped!,
    reviewNote: req.reviewNote,
    builderName: builder?.name ?? "Builder",
    requestedBy: name.get(req.requestedById) ?? "Builder user",
    reviewedBy: req.reviewedById ? (name.get(req.reviewedById) ?? "Staff") : null,
    isOwnRequest: req.requestedById === actor.userId,
    diff: diff.rows,
    stale: diff.stale,
    reason: diff.reason,
  };
}

function mergeDraft(current: DraftInput, c: ProjectUpdatePayload): DraftInput {
  const next: DraftInput = { ...current };
  if (c.description !== undefined) next.description = c.description;
  if (c.tagline !== undefined) next.tagline = c.tagline;
  if (c.possessionDate !== undefined) next.possessionDate = c.possessionDate;
  if (c.constructionStatus !== undefined) next.constructionStatus = c.constructionStatus;
  if (c.amenities !== undefined) next.amenities = c.amenities;
  if (c.configurations) {
    next.configurations = current.configurations.map((cfg) => {
      const upd = c.configurations!.find((x) => x.label.trim().toLowerCase() === cfg.label.trim().toLowerCase());
      return upd ? { ...cfg, priceMinPaise: upd.priceMinPaise, priceMaxPaise: upd.priceMaxPaise } : cfg;
    });
    for (const u of c.configurations) {
      if (!current.configurations.some((x) => x.label.trim().toLowerCase() === u.label.trim().toLowerCase())) {
        throw new HttpError(422, "validation_error", `Configuration "${u.label}" no longer exists on this project`, { configurations: `Unknown configuration "${u.label}"` });
      }
    }
  }
  return next;
}

async function applyNonMilestone(actor: Actor, req: RequestRow, ctx: Ctx) {
  const payload = storedPayloadSchemas[req.kind as Exclude<RequestKind, "COMMISSION_MILESTONE">].parse(req.payload);
  if (req.kind === "PROJECT_UPDATE") {
    const { changes } = payload as { changes: ProjectUpdatePayload };
    const project = await db.project.findFirst({ where: { id: req.projectId, deletedAt: null }, select: { draft: true, updatedAt: true } });
    if (!project) throw notFound("Project");
    await saveDraft(actor, req.projectId, { draft: mergeDraft(normalizeDraft(project.draft), changes), expectedUpdatedAt: project.updatedAt.toISOString() }, ctx);
    return;
  }
  const p = payload as { unitId: string; expectedVersion: number; reason: string; status?: UnitStatus; pricePaise?: number };
  const unit = await db.unit.findFirst({ where: { id: p.unitId, projectId: req.projectId }, select: { id: true, towerId: true, floorId: true, configurationId: true } });
  if (!unit) throw notFound("Unit");
  if (req.kind === "INVENTORY_STATUS") {
    await changeUnitStatus(actor, unit.id, { status: p.status, expectedVersion: p.expectedVersion, reason: `Builder request: ${p.reason}` }, ctx);
  } else {
    await updateUnit(actor, unit.id, { expectedVersion: p.expectedVersion, towerId: unit.towerId, floorId: unit.floorId, configurationId: unit.configurationId, pricePaise: p.pricePaise }, ctx);
  }
}

async function applyMilestone(tx: Tx, actor: Actor, req: RequestRow) {
  const p = storedPayloadSchemas.COMMISSION_MILESTONE.parse(req.payload);
  const booking = await tx.booking.findFirst({ where: { id: p.bookingId, projectId: req.projectId }, select: { id: true, claims: { select: { id: true } } } });
  if (!booking) throw notFound("Booking");
  const note = `${MILESTONE_LABEL[p.milestone]} reached on ${p.occurredOn} (reported by the builder)${p.note ? `: ${p.note}` : ""}`;
  await tx.bookingEvent.create({ data: { bookingId: booking.id, kind: "builder_milestone", actorId: actor.userId, note } });
  for (const c of booking.claims) await tx.commissionEvent.create({ data: { claimId: c.id, kind: "builder_milestone", deltaPaise: 0n, actorId: actor.userId, note } });
}

export async function reviewBuilderRequest(actor: Actor | null, id: string, raw: unknown, ctx: Ctx = {}) {
  if (!actor) throw new UnauthorizedError();
  const input = reviewDecisionSchema.parse(raw);
  const req = await db.builderChangeRequest.findUnique({ where: { id }, select: requestSelect });
  if (!req || !kindOk(req.kind)) throw notFound("Request");
  reviewPermissionFor(actor, req.kind);
  assertNotSelfApproval(actor, req.requestedById);
  if (req.status !== "PENDING") throw conflict("This request has already been reviewed");

  const claim = (status: "APPROVED" | "REJECTED", tx: Tx | typeof db) =>
    tx.builderChangeRequest.updateMany({ where: { id, status: "PENDING" }, data: { status, reviewedById: actor.userId, reviewedAt: new Date(), reviewNote: input.note?.trim() || null } });
  const finish = async (tx: Tx, status: "APPROVED" | "REJECTED") => {
    await audit({ actorId: actor.userId, action: `builder.request.${status === "APPROVED" ? "approve" : "reject"}`, resource: "builder_change_request", resourceId: id, meta: { kind: req.kind, projectId: req.projectId, builderId: req.builderId }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    const label = KIND_LABEL[req.kind as RequestKind].toLowerCase();
    await createNotification(
      {
        userId: req.requestedById,
        kind: "builder.request",
        title: status === "APPROVED" ? `Your ${label} request was approved` : `Your ${label} request was not approved`,
        body: input.note?.trim() || null,
        href: "/builder/requests",
        dedupeKey: `builder-request:${id}:${status}`,
      },
      tx,
    );
  };

  if (input.decision === "REJECT") {
    return db.$transaction(async (tx) => {
      if ((await claim("REJECTED", tx)).count === 0) throw conflict("This request was reviewed by someone else");
      await finish(tx, "REJECTED");
      return { id, status: "REJECTED" as const };
    });
  }

  if (req.kind === "COMMISSION_MILESTONE") {
    return db.$transaction(async (tx) => {
      if ((await claim("APPROVED", tx)).count === 0) throw conflict("This request was reviewed by someone else");
      await applyMilestone(tx, actor, req);
      await finish(tx, "APPROVED");
      return { id, status: "APPROVED" as const };
    });
  }

  if ((await claim("APPROVED", db)).count === 0) throw conflict("This request was reviewed by someone else");
  try {
    await applyNonMilestone(actor, req, ctx);
  } catch (e) {
    await db.builderChangeRequest.updateMany({ where: { id, status: "APPROVED", reviewedById: actor.userId }, data: { status: "PENDING", reviewedById: null, reviewedAt: null, reviewNote: null } });
    await audit({ actorId: actor.userId, action: "builder.request.apply_failed", resource: "builder_change_request", resourceId: id, meta: { kind: req.kind, error: e instanceof Error ? e.message.slice(0, 200) : "unknown" }, requestId: ctx.requestId, ip: ctx.ip });
    throw e;
  }
  await db.$transaction((tx) => finish(tx, "APPROVED"));
  return { id, status: "APPROVED" as const };
}

export async function pendingBuilderRequestCount(actor: Actor | null): Promise<number> {
  if (!actor) return 0;
  const kinds = reviewableKinds(actor);
  if (kinds.length === 0) return 0;
  return db.builderChangeRequest.count({ where: { status: "PENDING", kind: { in: kinds } } });
}

/** Cheap count for the navigation badge: held bookings to decide plus recently rejected requests. */
export async function builderAttentionCount(actor: Actor | null): Promise<number> {
  const s = await builderScope(actor);
  const [held, rejected] = await Promise.all([
    db.booking.count({ where: { project: s.projectWhere, status: "HELD" } }),
    db.builderChangeRequest.count({ where: { builderId: { in: s.builderIds }, status: "REJECTED", reviewedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } }),
  ]);
  return held + rejected;
}
