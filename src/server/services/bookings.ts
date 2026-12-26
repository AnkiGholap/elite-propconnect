import "server-only";
import { randomBytes } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import type { BookingStatus, UnitStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, can, type Actor } from "@/server/permissions";
import { HttpError, conflict, notFound } from "@/server/security/api";
import { rateLimit } from "@/server/security/rate-limit";
import { getStorage, validateUpload } from "@/server/storage";
import { createNotification, notifyRoles } from "@/server/services/notifications";
import { requireApprovedPartner, type RequestCtx } from "@/server/services/partners";
import { createClaimForConfirmedBooking, handleBookingCancelled } from "@/server/services/commissions";
import { registerHoldExpiry, registerJobHandler, registerScheduledJob } from "@/server/jobs/registry";
import { sendVisitReminders } from "@/server/services/visits";
import { holdHours, staffLeadScope, staleHours } from "@/features/bookings/scope";
import { isUnitStale, projectName } from "@/features/bookings/labels";
import { BOOKING_DOC_MAX_BYTES, BOOKING_DOC_MIME, bookingActionSchema, bookingRequestSchema, partnerBookingActionSchema } from "@/features/bookings/schema";

/**
 * Booking service.
 * Request -> HELD in one transaction that locks the unit row (SELECT ... FOR UPDATE); the partial unique index
 * `bookings_one_active_per_unit` is the backstop that turns any remaining race into a 409.
 * Builder confirmation is manual (`booking:confirm`). No payment is taken or held by the platform.
 * Partners only reach bookings of leads they own (404 otherwise); staff are scoped by lead assignment unless they hold a broad role.
 */

type Tx = Prisma.TransactionClient;
type Who = { kind: "partner"; partnerId: string } | { kind: "staff" };
const BOOKING_STATUSES: BookingStatus[] = ["REQUESTED", "HELD", "BUILDER_CONFIRMED", "CANCELLED", "EXPIRED", "REJECTED"];
const VISIT_REMINDER_JOB = "job.visit_reminders";
const REF_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newReference = () => `BK-${Array.from(randomBytes(8), (b) => REF_ALPHABET[b % REF_ALPHABET.length]).join("")}`;

function bad(field: string, message: string): never {
  throw new HttpError(422, "validation_error", message, { [field]: message });
}

const lockBooking = (tx: Tx, id: string) => tx.$executeRaw`SELECT id FROM bookings WHERE id = ${id} FOR UPDATE`;

type LockedUnit = { id: string; status: UnitStatus; projectId: string; pricePaise: bigint | null };
async function lockUnit(tx: Tx, unitId: string): Promise<LockedUnit | null> {
  const rows = await tx.$queryRaw<LockedUnit[]>`SELECT id, status, "projectId", "pricePaise" FROM units WHERE id = ${unitId} FOR UPDATE`;
  return rows[0] ?? null;
}

async function setUnitStatus(tx: Tx, unit: LockedUnit, to: UnitStatus, actorId: string | null, reason: string) {
  await tx.unit.update({ where: { id: unit.id }, data: { status: to, statusUpdatedAt: new Date(), statusSource: "booking", version: { increment: 1 } } });
  await tx.inventoryEvent.create({ data: { unitId: unit.id, fromStatus: unit.status, toStatus: to, actorId, source: "booking", reason } });
}

async function releaseUnit(tx: Tx, unitId: string | null, actorId: string | null, reason: string) {
  if (!unitId) return;
  const unit = await lockUnit(tx, unitId);
  if (unit && (unit.status === "HOLD" || unit.status === "BOOKED")) await setUnitStatus(tx, unit, "AVAILABLE", actorId, reason);
}

/* ───────────────────────── views ───────────────────────── */

const bookingSelect = {
  id: true,
  reference: true,
  status: true,
  holdExpiresAt: true,
  agreedPricePaise: true,
  confirmedAt: true,
  createdAt: true,
  lead: { select: { id: true, name: true, ownerPartner: { select: { id: true, companyName: true } } } },
  project: { select: { id: true, draft: true } },
  unit: { select: { id: true, code: true, status: true, statusUpdatedAt: true, tower: { select: { name: true } }, floor: { select: { number: true } }, configuration: { select: { label: true } } } },
  events: { orderBy: { createdAt: "desc" as const }, select: { id: true, kind: true, note: true, createdAt: true }, take: 50 },
  documents: { orderBy: { createdAt: "desc" as const }, select: { id: true, title: true, createdAt: true } },
} satisfies Prisma.BookingSelect;
type BookingRow = Prisma.BookingGetPayload<{ select: typeof bookingSelect }>;

function shape(b: BookingRow, partnerView: boolean) {
  const confirmed = b.events.find((e) => e.kind === "confirmed");
  return {
    id: b.id,
    reference: b.reference,
    status: b.status,
    holdExpiresAt: b.holdExpiresAt,
    holdLapsed: b.status === "HELD" && !!b.holdExpiresAt && b.holdExpiresAt.getTime() <= Date.now(),
    agreedPricePaise: b.agreedPricePaise === null ? null : Number(b.agreedPricePaise),
    confirmedAt: b.confirmedAt,
    createdAt: b.createdAt,
    leadId: b.lead.id,
    leadName: b.lead.name,
    partnerName: b.lead.ownerPartner?.companyName ?? null,
    projectId: b.project.id,
    projectName: projectName(b.project.draft),
    unit: b.unit
      ? { id: b.unit.id, code: b.unit.code, status: b.unit.status, tower: b.unit.tower?.name ?? null, floor: b.unit.floor?.number ?? null, configuration: b.unit.configuration?.label ?? null }
      : null,
    builderReference: confirmed?.note ?? null,
    events: b.events.filter((e) => !partnerView || !e.kind.startsWith("internal")),
    documents: b.documents,
  };
}
export type BookingView = ReturnType<typeof shape>;

/* ───────────────────────── request / hold ───────────────────────── */

type HoldLead = { id: string; name: string; status: string; assignedToId: string | null; ownershipExpiresAt: Date | null; ownerPartner: { userId: string } | null };

async function createHold(tx: Tx, p: { lead: HoldLead; unitId: string; agreedPricePaise?: number; note?: string; actorId: string; partner: boolean }) {
  if (p.lead.status === "LOST") throw conflict("A lost lead cannot hold a unit. Reopen it first.");
  if (p.partner && (!p.lead.ownershipExpiresAt || p.lead.ownershipExpiresAt <= new Date())) throw conflict("Ownership of this lead has expired. Contact the sales team to extend it.");

  const unit = await lockUnit(tx, p.unitId);
  if (!unit) throw notFound("Unit");
  const project = await tx.project.findFirst({ where: { id: unit.projectId, status: "PUBLISHED", deletedAt: null }, select: { id: true } });
  if (!project) throw notFound("Unit");
  if (unit.status !== "AVAILABLE") throw conflict("This unit is no longer available");

  const now = new Date();
  const hours = await holdHours(tx);
  const price = p.agreedPricePaise !== undefined ? BigInt(p.agreedPricePaise) : unit.pricePaise;
  const booking = await tx.booking.create({
    data: {
      reference: newReference(),
      leadId: p.lead.id,
      projectId: unit.projectId,
      unitId: unit.id,
      status: "HELD",
      holdExpiresAt: new Date(now.getTime() + hours * 3_600_000),
      agreedPricePaise: price,
      requestedById: p.actorId,
    },
    select: { id: true, reference: true, holdExpiresAt: true },
  });
  await setUnitStatus(tx, unit, "HOLD", p.actorId, `Held for booking ${booking.reference}`);
  await tx.bookingEvent.create({ data: { bookingId: booking.id, kind: "held", actorId: p.actorId, note: p.note || `Hold for ${hours} hours` } });
  await notifyRoles(["OPERATIONS_ADMIN", "SALES_MANAGER"], { kind: "booking.held", title: `Unit held for ${p.lead.name}`, body: `Booking ${booking.reference} awaits builder confirmation.`, href: `/admin/bookings/${booking.id}`, dedupeKey: `booking:${booking.id}:held` }, tx);
  return booking;
}

const holdLeadSelect = { id: true, name: true, status: true, assignedToId: true, ownershipExpiresAt: true, ownerPartner: { select: { userId: true } } } as const;

async function withRaceMapping<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw conflict("This unit is already held or booked");
    throw e;
  }
}

export async function requestPartnerBooking(actor: Actor | null, raw: unknown, ctx: RequestCtx = {}) {
  const partnerId = await requireApprovedPartner(actor);
  const input = bookingRequestSchema.parse(raw);
  await rateLimit(`booking-request:${partnerId}`, 30, 3600);
  return withRaceMapping(() =>
    db.$transaction(async (tx) => {
      const lead = await tx.lead.findFirst({ where: { id: input.leadId, ownerPartnerId: partnerId, deletedAt: null }, select: holdLeadSelect });
      if (!lead) throw notFound("Lead");
      const b = await createHold(tx, { lead, unitId: input.unitId, agreedPricePaise: input.agreedPricePaise, note: input.note, actorId: actor!.userId, partner: true });
      await audit({ actorId: actor!.userId, action: "booking.hold", resource: "booking", resourceId: b.id, meta: { unitId: input.unitId, leadId: lead.id }, requestId: ctx.requestId, ip: ctx.ip }, tx);
      return { id: b.id, reference: b.reference, holdExpiresAt: b.holdExpiresAt };
    }),
  );
}

export async function requestBookingStaff(actor: Actor | null, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "booking:manage");
  const input = bookingRequestSchema.parse(raw);
  return withRaceMapping(() =>
    db.$transaction(async (tx) => {
      const lead = await tx.lead.findFirst({ where: { id: input.leadId, ...staffLeadScope(actor) }, select: holdLeadSelect });
      if (!lead) throw notFound("Lead");
      const b = await createHold(tx, { lead, unitId: input.unitId, agreedPricePaise: input.agreedPricePaise, note: input.note, actorId: actor.userId, partner: false });
      await audit({ actorId: actor.userId, action: "booking.hold", resource: "booking", resourceId: b.id, meta: { unitId: input.unitId, leadId: lead.id }, requestId: ctx.requestId, ip: ctx.ip }, tx);
      return { id: b.id, reference: b.reference, holdExpiresAt: b.holdExpiresAt };
    }),
  );
}

/* ───────────────────────── decisions ───────────────────────── */

async function loadForUpdate(tx: Tx, id: string, who: Who, actor: Actor) {
  await lockBooking(tx, id);
  const leadWhere: Prisma.LeadWhereInput = who.kind === "partner" ? { ownerPartnerId: who.partnerId, deletedAt: null } : staffLeadScope(actor);
  const b = await tx.booking.findFirst({
    where: { id, lead: leadWhere },
    include: { lead: { select: { id: true, name: true, status: true, ownerPartner: { select: { userId: true } } } } },
  });
  if (!b) throw notFound("Booking");
  return b;
}

async function transitionBooking(tx: Tx, id: string, from: BookingStatus[], data: Prisma.BookingUpdateManyMutationInput) {
  const { count } = await tx.booking.updateMany({ where: { id, status: { in: from } }, data });
  if (count === 0) throw conflict("This booking was changed by someone else. Reload and try again.");
}

async function notifyPartner(tx: Tx, userId: string | undefined, title: string, bookingId: string, key: string) {
  if (userId) await createNotification({ userId, kind: "booking.update", title, href: `/partner/bookings/${bookingId}`, dedupeKey: `booking:${bookingId}:${key}` }, tx);
}

export async function actOnBookingStaff(actor: Actor | null, id: string, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "booking:manage");
  const input = bookingActionSchema.parse(raw);
  const meta = { requestId: ctx.requestId, ip: ctx.ip };
  if (input.action === "confirm" || input.action === "reject") authorize(actor, "booking:confirm");

  return db.$transaction(async (tx) => {
    const b = await loadForUpdate(tx, id, { kind: "staff" }, actor);
    const now = new Date();

    if (input.action === "note") {
      await tx.bookingEvent.create({ data: { bookingId: id, kind: "internal_note", actorId: actor.userId, note: input.note } });
      return { status: b.status };
    }

    if (input.action === "confirm") {
      if (b.status !== "HELD") throw conflict("Only a held booking can be confirmed");
      if (b.holdExpiresAt && b.holdExpiresAt <= now) throw conflict("The hold has expired. Request a new hold before confirming.");
      const unit = b.unitId ? await lockUnit(tx, b.unitId) : null;
      await transitionBooking(tx, id, ["HELD"], {
        status: "BUILDER_CONFIRMED",
        confirmedById: actor.userId,
        confirmedAt: now,
        holdExpiresAt: null,
        ...(input.agreedPricePaise !== undefined ? { agreedPricePaise: BigInt(input.agreedPricePaise) } : {}),
      });
      if (unit && unit.status !== "BOOKED") await setUnitStatus(tx, unit, "BOOKED", actor.userId, `Builder confirmed booking ${b.reference}`);
      if (b.lead.status !== "BOOKED") {
        await tx.lead.update({ where: { id: b.leadId }, data: { status: "BOOKED", lostReason: null } });
        await tx.leadStatusHistory.create({ data: { leadId: b.leadId, fromStatus: b.lead.status, toStatus: "BOOKED", actorId: actor.userId, reason: `Booking ${b.reference} confirmed by the builder` } });
        await tx.leadActivity.create({ data: { leadId: b.leadId, kind: "status", actorId: actor.userId, body: `Status changed from ${b.lead.status} to BOOKED: booking ${b.reference} confirmed` } });
      }
      await tx.bookingEvent.create({ data: { bookingId: id, kind: "confirmed", actorId: actor.userId, note: input.confirmationReference } });
      if (input.note) await tx.bookingEvent.create({ data: { bookingId: id, kind: "internal_note", actorId: actor.userId, note: input.note } });
      const claim = await createClaimForConfirmedBooking(tx, id, now);
      await tx.bookingEvent.create({
        data: { bookingId: id, kind: claim.created ? "internal_claim_created" : "internal_claim_skipped", actorId: actor.userId, note: claim.created ? claim.claimId : (claim.reason ?? null) },
      });
      await audit({ actorId: actor.userId, action: "booking.confirm", resource: "booking", resourceId: id, meta: { builderRef: input.confirmationReference, claim: claim.created ? "created" : (claim.reason ?? "none") }, ...meta }, tx);
      await notifyPartner(tx, b.lead.ownerPartner?.userId, `Booking ${b.reference} was confirmed by the builder`, id, "confirmed");
      return { status: "BUILDER_CONFIRMED" as const };
    }

    if (input.action === "reject") {
      if (b.status !== "HELD") throw conflict("Only a held booking can be rejected");
      await transitionBooking(tx, id, ["HELD"], { status: "REJECTED", holdExpiresAt: null });
      await releaseUnit(tx, b.unitId, actor.userId, `Booking ${b.reference} rejected`);
      await tx.bookingEvent.create({ data: { bookingId: id, kind: "rejected", actorId: actor.userId, note: input.reason } });
      await audit({ actorId: actor.userId, action: "booking.reject", resource: "booking", resourceId: id, ...meta }, tx);
      await notifyPartner(tx, b.lead.ownerPartner?.userId, `Booking ${b.reference} was not accepted`, id, "rejected");
      return { status: "REJECTED" as const };
    }

    if (b.status !== "HELD" && b.status !== "BUILDER_CONFIRMED") throw conflict("This booking can no longer be cancelled");
    const wasConfirmed = b.status === "BUILDER_CONFIRMED";
    if (wasConfirmed && !can(actor, "booking:confirm")) throw conflict("Cancelling a confirmed booking needs the booking confirmation permission");
    await transitionBooking(tx, id, ["HELD", "BUILDER_CONFIRMED"], { status: "CANCELLED", holdExpiresAt: null });
    await releaseUnit(tx, b.unitId, actor.userId, `Booking ${b.reference} cancelled`);
    await tx.bookingEvent.create({ data: { bookingId: id, kind: "cancelled", actorId: actor.userId, note: input.reason } });
    if (wasConfirmed) {
      await handleBookingCancelled(tx, id, actor.userId);
      const other = await tx.booking.count({ where: { leadId: b.leadId, status: "BUILDER_CONFIRMED", id: { not: id } } });
      if (other === 0 && b.lead.status === "BOOKED") {
        await tx.lead.update({ where: { id: b.leadId }, data: { status: "NEGOTIATION" } });
        await tx.leadStatusHistory.create({ data: { leadId: b.leadId, fromStatus: "BOOKED", toStatus: "NEGOTIATION", actorId: actor.userId, reason: `Booking ${b.reference} cancelled` } });
      }
    }
    await audit({ actorId: actor.userId, action: "booking.cancel", resource: "booking", resourceId: id, meta: { wasConfirmed }, ...meta }, tx);
    await notifyPartner(tx, b.lead.ownerPartner?.userId, `Booking ${b.reference} was cancelled`, id, "cancelled");
    return { status: "CANCELLED" as const };
  });
}

export async function cancelPartnerBooking(actor: Actor | null, id: string, raw: unknown, ctx: RequestCtx = {}) {
  const partnerId = await requireApprovedPartner(actor);
  const input = partnerBookingActionSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const b = await loadForUpdate(tx, id, { kind: "partner", partnerId }, actor!);
    if (b.status !== "HELD") throw conflict("Only a held booking can be cancelled. Contact the sales team for confirmed bookings.");
    await transitionBooking(tx, id, ["HELD"], { status: "CANCELLED", holdExpiresAt: null });
    await releaseUnit(tx, b.unitId, actor!.userId, `Booking ${b.reference} cancelled by partner`);
    await tx.bookingEvent.create({ data: { bookingId: id, kind: "cancelled", actorId: actor!.userId, note: input.reason } });
    await audit({ actorId: actor!.userId, action: "booking.cancel", resource: "booking", resourceId: id, meta: { by: "partner" }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    await notifyRoles(["OPERATIONS_ADMIN", "SALES_MANAGER"], { kind: "booking.update", title: `Partner cancelled booking ${b.reference}`, href: `/admin/bookings/${id}`, dedupeKey: `booking:${id}:partner-cancelled` }, tx);
    return { status: "CANCELLED" as const };
  });
}

/* ───────────────────────── hold expiry (job) ───────────────────────── */

/** Expires due holds and releases their units. Each booking is handled in its own transaction so one failure never blocks the rest. */
export async function expireHolds(now = new Date()) {
  let expired = 0;
  let failed = 0;
  for (let batch = 0; batch < 20; batch++) {
    const due = await db.booking.findMany({ where: { status: "HELD", holdExpiresAt: { lte: now } }, select: { id: true }, orderBy: { holdExpiresAt: "asc" }, take: 100 });
    if (due.length === 0) break;
    let progressed = 0;
    for (const { id } of due) {
      try {
        const done = await db.$transaction(async (tx) => {
          await lockBooking(tx, id);
          const b = await tx.booking.findUnique({ where: { id }, select: { id: true, reference: true, status: true, holdExpiresAt: true, unitId: true, lead: { select: { name: true, ownerPartner: { select: { userId: true } } } } } });
          if (!b || b.status !== "HELD" || !b.holdExpiresAt || b.holdExpiresAt > now) return false;
          await transitionBooking(tx, id, ["HELD"], { status: "EXPIRED" });
          await releaseUnit(tx, b.unitId, null, `Hold for booking ${b.reference} expired`);
          await tx.bookingEvent.create({ data: { bookingId: id, kind: "expired", note: "Hold expired without builder confirmation" } });
          await audit({ action: "booking.expire", resource: "booking", resourceId: id }, tx);
          await notifyPartner(tx, b.lead.ownerPartner?.userId, `The hold on booking ${b.reference} expired`, id, "expired");
          return true;
        });
        if (done) {
          expired++;
          progressed++;
        }
      } catch {
        failed++;
      }
    }
    if (progressed === 0) break;
  }
  return { expired, failed };
}

/** Wires hold expiry and visit reminders into the job registry. Idempotent; call once from the job bootstrap. */
export function registerBookingJobs() {
  registerHoldExpiry({ expireHolds: async (now) => expireHolds(now) });
  registerJobHandler(VISIT_REMINDER_JOB, async (_event, { now }) => sendVisitReminders(now));
  registerScheduledJob({ type: VISIT_REMINDER_JOB, everySeconds: 900 });
}

/* ───────────────────────── reads ───────────────────────── */

export async function listBookingsStaff(actor: Actor | null, opts: { status?: string; projectId?: string; page?: number; pageSize?: number } = {}) {
  authorize(actor, "booking:manage");
  const status = BOOKING_STATUSES.find((s) => s === opts.status);
  const pageSize = Math.min(Math.max(opts.pageSize ?? 25, 1), 100);
  const page = Math.max(opts.page ?? 1, 1);
  const where: Prisma.BookingWhereInput = { lead: staffLeadScope(actor), ...(status ? { status } : {}), ...(opts.projectId ? { projectId: opts.projectId } : {}) };
  const [total, rows, grouped] = await Promise.all([
    db.booking.count({ where }),
    db.booking.findMany({ where, select: bookingSelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize }),
    db.booking.groupBy({ by: ["status"], where: { lead: staffLeadScope(actor) }, _count: { _all: true } }),
  ]);
  const counts: Record<string, number> = Object.fromEntries(BOOKING_STATUSES.map((s) => [s, 0]));
  for (const g of grouped) counts[g.status] = g._count._all;
  return { items: rows.map((r) => shape(r, false)), total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)), counts };
}

export async function getBookingStaff(actor: Actor | null, id: string) {
  authorize(actor, "booking:manage");
  const b = await db.booking.findFirst({ where: { id, lead: staffLeadScope(actor) }, select: bookingSelect });
  if (!b) throw notFound("Booking");
  const claims = can(actor, "finance:read")
    ? await db.commissionClaim.findMany({ where: { bookingId: id }, select: { id: true, status: true, amountPaise: true } })
    : [];
  return { ...shape(b, false), claims: claims.map((c) => ({ id: c.id, status: c.status, amountPaise: Number(c.amountPaise) })), permissions: { confirm: can(actor, "booking:confirm") } };
}

export async function listPartnerBookings(actor: Actor | null) {
  const partnerId = await requireApprovedPartner(actor);
  const rows = await db.booking.findMany({ where: { lead: { ownerPartnerId: partnerId, deletedAt: null } }, select: bookingSelect, orderBy: { createdAt: "desc" }, take: 200 });
  return rows.map((r) => shape(r, true));
}

export async function getPartnerBooking(actor: Actor | null, id: string) {
  const partnerId = await requireApprovedPartner(actor);
  const b = await db.booking.findFirst({ where: { id, lead: { ownerPartnerId: partnerId, deletedAt: null } }, select: bookingSelect });
  if (!b) throw notFound("Booking");
  return shape(b, true);
}

/** Units of a published project with an availability-confirmed flag; stale statuses read as "unconfirmed". */
export async function listBookableUnits(actor: Actor | null, projectId: string) {
  if (actor?.partnerId) await requireApprovedPartner(actor);
  else authorize(actor, "booking:manage");
  const project = await db.project.findFirst({ where: { id: projectId, status: "PUBLISHED", deletedAt: null }, select: { id: true } });
  if (!project) throw notFound("Project");
  const [hours, units] = await Promise.all([
    staleHours(db),
    db.unit.findMany({
      where: { projectId },
      orderBy: { code: "asc" },
      take: 500,
      select: { id: true, code: true, status: true, pricePaise: true, statusUpdatedAt: true, tower: { select: { name: true } }, floor: { select: { number: true } }, configuration: { select: { label: true } } },
    }),
  ]);
  const now = new Date();
  return {
    staleHours: hours,
    units: units.map((u) => ({
      id: u.id,
      code: u.code,
      status: u.status,
      pricePaise: u.pricePaise === null ? null : Number(u.pricePaise),
      tower: u.tower?.name ?? null,
      floor: u.floor?.number ?? null,
      configuration: u.configuration?.label ?? null,
      statusUpdatedAt: u.statusUpdatedAt,
      unconfirmed: isUnitStale(u.statusUpdatedAt, hours, now),
    })),
  };
}

/* ───────────────────────── documents ───────────────────────── */

const MAX_DOCS = 20;
const EXT_MIME: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png" };

async function documentScope(actor: Actor | null, who: "partner" | "staff") {
  if (who === "partner") {
    const partnerId = await requireApprovedPartner(actor);
    return { actor: actor!, lead: { ownerPartnerId: partnerId, deletedAt: null } satisfies Prisma.LeadWhereInput };
  }
  authorize(actor, "booking:manage");
  return { actor, lead: staffLeadScope(actor) };
}

export async function addBookingDocument(actor: Actor | null, who: "partner" | "staff", bookingId: string, input: { bytes: Buffer; declaredMime: string; title: string }, ctx: RequestCtx = {}) {
  const scope = await documentScope(actor, who);
  const title = input.title.trim().slice(0, 120);
  if (title.length < 2) bad("title", "Give the document a short title");
  await rateLimit(`booking-doc:${scope.actor.userId}`, 40, 3600);
  const booking = await db.booking.findFirst({ where: { id: bookingId, lead: scope.lead }, select: { id: true, status: true, _count: { select: { documents: true } } } });
  if (!booking) throw notFound("Booking");
  if (booking.status !== "HELD" && booking.status !== "BUILDER_CONFIRMED") throw conflict("Documents can only be added to an active booking");
  if (booking._count.documents >= MAX_DOCS) throw conflict(`A booking can have at most ${MAX_DOCS} documents`);
  const { mime, ext } = validateUpload(input.bytes, input.declaredMime, { maxBytes: BOOKING_DOC_MAX_BYTES, allow: BOOKING_DOC_MIME });
  const stored = await getStorage().put({ bytes: input.bytes, mimeType: mime, prefix: `bookings/${bookingId}`, ext, isPublic: false });
  try {
    const doc = await db.$transaction(async (tx) => {
      const d = await tx.bookingDocument.create({ data: { bookingId, title, storageKey: stored.key }, select: { id: true, title: true, createdAt: true } });
      await tx.bookingEvent.create({ data: { bookingId, kind: "document_added", actorId: scope.actor.userId, note: title } });
      await audit({ actorId: scope.actor.userId, action: "booking.document.add", resource: "booking", resourceId: bookingId, meta: { bytes: stored.sizeBytes }, requestId: ctx.requestId, ip: ctx.ip }, tx);
      return d;
    });
    return doc;
  } catch (e) {
    await getStorage().delete(stored.key);
    throw e;
  }
}

export async function readBookingDocument(actor: Actor | null, who: "partner" | "staff", bookingId: string, docId: string, ctx: RequestCtx = {}) {
  const scope = await documentScope(actor, who);
  const doc = await db.bookingDocument.findFirst({ where: { id: docId, bookingId, booking: { lead: scope.lead } }, select: { title: true, storageKey: true } });
  if (!doc || !doc.storageKey.startsWith("private/")) throw notFound("Document");
  const file = await getStorage().get(doc.storageKey);
  if (!file) throw notFound("Document");
  await audit({ actorId: scope.actor.userId, action: "booking.document.read", resource: "booking", resourceId: bookingId, requestId: ctx.requestId, ip: ctx.ip });
  const ext = doc.storageKey.split(".").pop() ?? "";
  return { bytes: file.bytes, title: doc.title, mime: EXT_MIME[ext] ?? "application/octet-stream", ext };
}
