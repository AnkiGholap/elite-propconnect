import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { ClaimStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { assertNotSelfApproval, authorize, can, type Actor } from "@/server/permissions";
import { HttpError, conflict, notFound } from "@/server/security/api";
import { rateLimit } from "@/server/security/rate-limit";
import { createNotification, notifyRoles } from "@/server/services/notifications";
import { requireApprovedPartner, type RequestCtx } from "@/server/services/partners";
import { projectName } from "@/features/bookings/labels";
import { taxRateBps } from "@/features/bookings/scope";
import { toSafeCsv } from "@/features/crm/csv";
import { applyBps, FORMULA, paiseToRupeeString } from "@/features/commissions/calc";
import { claimActionSchema, milestonesSchema, payoutSchema, ruleActionSchema, ruleCreateSchema, type Milestone } from "@/features/commissions/schema";

/**
 * Commission service.
 *
 * Rules: created disabled; every version is immutable. A version must be approved by a second holder of
 * `commission:rule:write` (not its author) before it can be used, and a rule must be enabled to produce claims.
 * Claims: amount is computed once, with integer math, from the agreed price and the approved version, and stored with
 * an immutable snapshot. Money columns never change after creation; adjustments and reversals are append-only
 * CommissionEvent rows (signed deltaPaise), and net = amountPaise + sum(deltas).
 * Payout records are reconciliation entries only. The platform moves no money.
 */

type Tx = Prisma.TransactionClient;
const ALL_CLAIM_STATUSES: ClaimStatus[] = ["DRAFT", "SUBMITTED", "APPROVED", "REJECTED", "INVOICED", "PAID", "REVERSED"];

const lockClaim = (tx: Tx, id: string) => tx.$executeRaw`SELECT id FROM commission_claims WHERE id = ${id} FOR UPDATE`;

function bad(field: string, message: string): never {
  throw new HttpError(422, "validation_error", message, { [field]: message });
}

const num = (v: bigint | null | undefined) => (v === null || v === undefined ? 0 : Number(v));

/* ───────────────────────── rules ───────────────────────── */

const RULE_VERSION_CREATED = "commission.rule_version.create";

async function versionAuthors(ids: string[]): Promise<Map<string, string | null>> {
  if (ids.length === 0) return new Map();
  const rows = await db.auditLog.findMany({ where: { action: RULE_VERSION_CREATED, resource: "commission_rule_version", resourceId: { in: ids } }, select: { resourceId: true, actorId: true } });
  return new Map(rows.map((r) => [r.resourceId!, r.actorId]));
}

function readRules(actor: Actor | null): asserts actor is Actor {
  if (can(actor, "commission:rule:write")) authorize(actor, "commission:rule:write");
  else authorize(actor, "finance:read");
}

export async function listRules(actor: Actor | null) {
  readRules(actor);
  const rules = await db.commissionRule.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { project: { select: { id: true, draft: true } }, versions: { orderBy: { number: "desc" } } },
  });
  const authors = await versionAuthors(rules.flatMap((r) => r.versions.map((v) => v.id)));
  return rules.map((r) => ({
    id: r.id,
    name: r.name,
    enabled: r.enabled,
    projectId: r.projectId,
    projectName: projectName(r.project.draft),
    createdAt: r.createdAt,
    versions: r.versions.map((v) => ({
      id: v.id,
      number: v.number,
      rateBps: v.rateBps,
      trigger: v.trigger,
      milestones: v.milestones ? (milestonesSchema.safeParse(v.milestones).data ?? null) : null,
      approvedById: v.approvedById,
      createdById: authors.get(v.id) ?? null,
      effectiveFrom: v.effectiveFrom,
      createdAt: v.createdAt,
    })),
  }));
}

export async function listRuleProjects(actor: Actor | null) {
  authorize(actor, "commission:rule:write");
  const rows = await db.project.findMany({ where: { deletedAt: null, status: { not: "ARCHIVED" } }, select: { id: true, draft: true }, orderBy: { updatedAt: "desc" }, take: 300 });
  return rows.map((r) => ({ id: r.id, name: projectName(r.draft) }));
}

export async function createRule(actor: Actor | null, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "commission:rule:write");
  const input = ruleCreateSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const project = await tx.project.findFirst({ where: { id: input.projectId, deletedAt: null }, select: { id: true } });
    if (!project) bad("projectId", "Project not found");
    const rule = await tx.commissionRule.create({ data: { projectId: input.projectId, name: input.name, enabled: false } });
    const version = await tx.commissionRuleVersion.create({
      data: { ruleId: rule.id, number: 1, rateBps: input.rateBps, trigger: input.trigger, milestones: input.milestones ?? Prisma.DbNull, effectiveFrom: input.effectiveFrom ?? new Date() },
    });
    await audit({ actorId: actor.userId, action: RULE_VERSION_CREATED, resource: "commission_rule_version", resourceId: version.id, meta: { ruleId: rule.id, number: 1, rateBps: input.rateBps, trigger: input.trigger }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    await audit({ actorId: actor.userId, action: "commission.rule.create", resource: "commission_rule", resourceId: rule.id, requestId: ctx.requestId, ip: ctx.ip }, tx);
    await notifyRoles(["SUPER_ADMIN", "OPERATIONS_ADMIN"], { kind: "commission.rule_review", title: "A commission rule version needs approval", href: "/admin/finance/rules", dedupeKey: `rule-version:${version.id}` }, tx);
    return { ruleId: rule.id, versionId: version.id };
  });
}

export async function actOnRule(actor: Actor | null, ruleId: string, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "commission:rule:write");
  const input = ruleActionSchema.parse(raw);
  const rule = await db.commissionRule.findUnique({ where: { id: ruleId }, select: { id: true, projectId: true, enabled: true } });
  if (!rule) throw notFound("Rule");

  if (input.action === "add_version") {
    try {
      return await db.$transaction(async (tx) => {
        const last = await tx.commissionRuleVersion.aggregate({ where: { ruleId }, _max: { number: true } });
        const number = (last._max.number ?? 0) + 1;
        const v = await tx.commissionRuleVersion.create({
          data: { ruleId, number, rateBps: input.rateBps, trigger: input.trigger, milestones: input.milestones ?? Prisma.DbNull, effectiveFrom: input.effectiveFrom ?? new Date() },
        });
        await audit({ actorId: actor.userId, action: RULE_VERSION_CREATED, resource: "commission_rule_version", resourceId: v.id, meta: { ruleId, number, rateBps: input.rateBps, trigger: input.trigger }, requestId: ctx.requestId, ip: ctx.ip }, tx);
        await notifyRoles(["SUPER_ADMIN", "OPERATIONS_ADMIN"], { kind: "commission.rule_review", title: "A commission rule version needs approval", href: "/admin/finance/rules", dedupeKey: `rule-version:${v.id}` }, tx);
        return { versionId: v.id, number };
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw conflict("Another version was added at the same time. Reload and try again.");
      throw e;
    }
  }

  if (input.action === "approve_version") {
    const version = await db.commissionRuleVersion.findFirst({ where: { id: input.versionId, ruleId }, select: { id: true, approvedById: true } });
    if (!version) throw notFound("Rule version");
    if (version.approvedById) throw conflict("This version is already approved");
    const author = (await versionAuthors([version.id])).get(version.id);
    if (!author) throw conflict("The author of this version cannot be established, so it cannot be approved");
    assertNotSelfApproval(actor, author);
    const { count } = await db.commissionRuleVersion.updateMany({ where: { id: version.id, approvedById: null }, data: { approvedById: actor.userId } });
    if (count === 0) throw conflict("This version was approved by someone else");
    await audit({ actorId: actor.userId, action: "commission.rule_version.approve", resource: "commission_rule_version", resourceId: version.id, meta: { ruleId }, requestId: ctx.requestId, ip: ctx.ip });
    return { versionId: version.id };
  }

  if (input.action === "enable") {
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`commission-rule:${rule.projectId}`}, 0))`;
      const approved = await tx.commissionRuleVersion.count({ where: { ruleId, approvedById: { not: null } } });
      if (approved === 0) throw conflict("Approve a version (by someone other than its author) before enabling this rule");
      const other = await tx.commissionRule.findFirst({ where: { projectId: rule.projectId, enabled: true, id: { not: ruleId } }, select: { name: true } });
      if (other) throw conflict(`Another rule (${other.name}) is already enabled for this project. Disable it first.`);
      await tx.commissionRule.update({ where: { id: ruleId }, data: { enabled: true } });
      await audit({ actorId: actor.userId, action: "commission.rule.enable", resource: "commission_rule", resourceId: ruleId, requestId: ctx.requestId, ip: ctx.ip }, tx);
      return { enabled: true };
    });
  }

  await db.commissionRule.update({ where: { id: ruleId }, data: { enabled: false } });
  await audit({ actorId: actor.userId, action: "commission.rule.disable", resource: "commission_rule", resourceId: ruleId, requestId: ctx.requestId, ip: ctx.ip });
  return { enabled: false };
}

/* ───────────────────────── claim creation (called inside the booking-confirmation transaction) ───────────────────────── */

export type ClaimCreation = { created: boolean; claimId?: string; reason?: "no_partner" | "no_rule" | "no_price" | "exists" };

export async function createClaimForConfirmedBooking(tx: Tx, bookingId: string, now = new Date()): Promise<ClaimCreation> {
  const booking = await tx.booking.findUnique({
    where: { id: bookingId },
    select: { id: true, reference: true, projectId: true, leadId: true, agreedPricePaise: true, lead: { select: { name: true, ownerPartnerId: true, ownerPartner: { select: { userId: true } } } } },
  });
  if (!booking) throw notFound("Booking");
  const partnerId = booking.lead.ownerPartnerId;
  if (!partnerId) return { created: false, reason: "no_partner" };

  const rule = await tx.commissionRule.findFirst({ where: { projectId: booking.projectId, enabled: true }, select: { id: true } });
  const version = rule
    ? await tx.commissionRuleVersion.findFirst({ where: { ruleId: rule.id, approvedById: { not: null }, effectiveFrom: { lte: now } }, orderBy: { number: "desc" } })
    : null;
  if (!rule || !version) return { created: false, reason: "no_rule" };
  if (booking.agreedPricePaise === null || booking.agreedPricePaise <= 0n) return { created: false, reason: "no_price" };

  const amount = applyBps(booking.agreedPricePaise, version.rateBps);
  const snapshot = {
    basisPaise: booking.agreedPricePaise.toString(),
    rateBps: version.rateBps,
    ruleId: rule.id,
    ruleVersionId: version.id,
    ruleVersionNumber: version.number,
    trigger: version.trigger,
    milestones: version.milestones ?? null,
    formula: FORMULA,
    calculatedAt: now.toISOString(),
  } satisfies Prisma.InputJsonObject;

  const res = await tx.commissionClaim.createMany({
    data: [{ partnerId, bookingId, leadId: booking.leadId, ruleVersionId: version.id, snapshot, amountPaise: amount, status: "DRAFT" }],
    skipDuplicates: true,
  });
  const claim = await tx.commissionClaim.findUniqueOrThrow({ where: { bookingId_ruleVersionId_partnerId: { bookingId, ruleVersionId: version.id, partnerId } }, select: { id: true } });
  if (res.count === 0) return { created: false, claimId: claim.id, reason: "exists" };

  await tx.commissionEvent.create({ data: { claimId: claim.id, kind: "created", deltaPaise: 0n, note: `Calculated ${amount} paise at ${version.rateBps} bps` } });
  if (booking.lead.ownerPartner?.userId) {
    await createNotification({ userId: booking.lead.ownerPartner.userId, kind: "commission.claim_created", title: "A commission claim was drafted", body: `Booking ${booking.reference} was confirmed.`, href: `/partner/commissions/${claim.id}`, dedupeKey: `claim:${claim.id}:created` }, tx);
  }
  return { created: true, claimId: claim.id };
}

/** Called when a confirmed booking is cancelled: closes open claims and flags settled ones for finance review. */
export async function handleBookingCancelled(tx: Tx, bookingId: string, actorId: string) {
  const claims = await tx.commissionClaim.findMany({ where: { bookingId, status: { in: ["DRAFT", "SUBMITTED", "APPROVED", "INVOICED", "PAID"] } }, include: { events: { select: { deltaPaise: true } } } });
  for (const c of claims) {
    await lockClaim(tx, c.id);
    const net = c.amountPaise + c.events.reduce((n, e) => n + e.deltaPaise, 0n);
    if (c.status === "DRAFT" || c.status === "SUBMITTED") {
      await tx.commissionClaim.update({ where: { id: c.id }, data: { status: "REJECTED" } });
      await tx.commissionEvent.create({ data: { claimId: c.id, kind: "rejected", actorId, note: "Booking was cancelled" } });
    } else if (c.status === "APPROVED") {
      await tx.commissionClaim.update({ where: { id: c.id }, data: { status: "REVERSED" } });
      await tx.commissionEvent.create({ data: { claimId: c.id, kind: "reversed", deltaPaise: -net, actorId, note: "Booking was cancelled" } });
    } else {
      await tx.commissionEvent.create({ data: { claimId: c.id, kind: "booking_cancelled_review", actorId, note: "Booking was cancelled after invoicing or payout; finance review needed" } });
      await notifyRoles(["FINANCE_APPROVER"], { kind: "commission.review", title: "A settled claim's booking was cancelled", href: `/admin/finance/claims/${c.id}`, dedupeKey: `claim:${c.id}:booking-cancelled` }, tx);
    }
  }
}

/* ───────────────────────── claim reads ───────────────────────── */

const claimInclude = {
  partner: { select: { id: true, companyName: true } },
  lead: { select: { id: true, name: true } },
  booking: { select: { id: true, reference: true, agreedPricePaise: true, project: { select: { id: true, draft: true } } } },
  events: { orderBy: { createdAt: "desc" as const }, select: { id: true, kind: true, deltaPaise: true, actorId: true, note: true, createdAt: true } },
  invoices: { orderBy: { createdAt: "desc" as const } },
  payouts: { orderBy: { createdAt: "desc" as const } },
} satisfies Prisma.CommissionClaimInclude;
type ClaimRow = Prisma.CommissionClaimGetPayload<{ include: typeof claimInclude }>;

function shapeClaim(c: ClaimRow, partnerView: boolean) {
  const adjustments = c.events.reduce((n, e) => n + e.deltaPaise, 0n);
  const net = c.amountPaise + adjustments;
  const paid = c.payouts.reduce((n, p) => n + p.amountPaise, 0n);
  return {
    id: c.id,
    status: c.status,
    partnerId: c.partnerId,
    partnerName: c.partner.companyName,
    leadId: c.lead.id,
    leadName: c.lead.name,
    bookingId: c.booking.id,
    bookingReference: c.booking.reference,
    projectName: projectName(c.booking.project.draft),
    amountPaise: num(c.amountPaise),
    adjustmentsPaise: num(adjustments),
    netPaise: num(net),
    paidPaise: num(paid),
    outstandingPaise: num(net > paid ? net - paid : 0n),
    snapshot: c.snapshot as Record<string, unknown>,
    submittedById: partnerView ? null : c.submittedById,
    approvedById: partnerView ? null : c.approvedById,
    approvedAt: c.approvedAt,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    events: c.events.map((e) => ({ id: e.id, kind: e.kind, deltaPaise: num(e.deltaPaise), note: e.note, createdAt: e.createdAt })),
    invoices: c.invoices.map((i) => ({ id: i.id, number: i.number, amountPaise: num(i.amountPaise), taxPaise: num(i.taxPaise), createdAt: i.createdAt })),
    payouts: c.payouts.map((p) => ({ id: p.id, amountPaise: num(p.amountPaise), reference: p.reference, paidAt: p.paidAt, createdAt: p.createdAt })),
  };
}
export type ClaimView = ReturnType<typeof shapeClaim>;

export async function listClaimsStaff(actor: Actor | null, opts: { status?: string; partnerId?: string; page?: number; pageSize?: number } = {}) {
  authorize(actor, "finance:read");
  const status = ALL_CLAIM_STATUSES.find((s) => s === opts.status);
  const pageSize = Math.min(Math.max(opts.pageSize ?? 25, 1), 100);
  const page = Math.max(opts.page ?? 1, 1);
  const where: Prisma.CommissionClaimWhereInput = { ...(status ? { status } : {}), ...(opts.partnerId ? { partnerId: opts.partnerId } : {}) };
  const [total, rows, grouped] = await Promise.all([
    db.commissionClaim.count({ where }),
    db.commissionClaim.findMany({ where, include: claimInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize }),
    db.commissionClaim.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const counts: Record<string, number> = Object.fromEntries(ALL_CLAIM_STATUSES.map((s) => [s, 0]));
  for (const g of grouped) counts[g.status] = g._count._all;
  return { items: rows.map((r) => shapeClaim(r, false)), total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)), counts };
}

export async function getClaimStaff(actor: Actor | null, id: string) {
  authorize(actor, "finance:read");
  const c = await db.commissionClaim.findUnique({ where: { id }, include: claimInclude });
  if (!c) throw notFound("Claim");
  return shapeClaim(c, false);
}

export async function listPartnerClaims(actor: Actor | null) {
  const partnerId = await requireApprovedPartner(actor);
  const rows = await db.commissionClaim.findMany({ where: { partnerId }, include: claimInclude, orderBy: { createdAt: "desc" }, take: 300 });
  return rows.map((r) => shapeClaim(r, true));
}

export async function getPartnerClaim(actor: Actor | null, id: string) {
  const partnerId = await requireApprovedPartner(actor);
  const c = await db.commissionClaim.findFirst({ where: { id, partnerId }, include: claimInclude });
  if (!c) throw notFound("Claim");
  return shapeClaim(c, true);
}

export async function partnerStatementCsv(actor: Actor | null, ctx: RequestCtx = {}) {
  const partnerId = await requireApprovedPartner(actor);
  await rateLimit(`claim-statement:${partnerId}`, 10, 3600);
  const claims = (await db.commissionClaim.findMany({ where: { partnerId }, include: claimInclude, orderBy: { createdAt: "desc" }, take: 5000 })).map((c) => shapeClaim(c, true));
  await audit({ actorId: actor!.userId, action: "commission.statement_export", resource: "commission_claim", meta: { partnerId, count: claims.length }, requestId: ctx.requestId, ip: ctx.ip });
  return toSafeCsv(
    ["claim", "booking", "lead", "project", "status", "amount_inr", "adjustments_inr", "net_inr", "paid_inr", "created"],
    claims.map((c) => ({
      claim: c.id,
      booking: c.bookingReference,
      lead: c.leadName,
      project: c.projectName,
      status: c.status,
      amount_inr: paiseToRupeeString(c.amountPaise),
      adjustments_inr: paiseToRupeeString(c.adjustmentsPaise),
      net_inr: paiseToRupeeString(c.netPaise),
      paid_inr: paiseToRupeeString(c.paidPaise),
      created: c.createdAt,
    })),
  );
}

export async function listPayouts(actor: Actor | null, opts: { page?: number; pageSize?: number } = {}) {
  authorize(actor, "finance:read");
  const pageSize = Math.min(Math.max(opts.pageSize ?? 25, 1), 100);
  const page = Math.max(opts.page ?? 1, 1);
  const [total, rows] = await Promise.all([
    db.payoutRecord.count(),
    db.payoutRecord.findMany({
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { claim: { select: { id: true, partner: { select: { companyName: true } }, booking: { select: { reference: true } } } } },
    }),
  ]);
  return {
    items: rows.map((p) => ({ id: p.id, claimId: p.claim.id, partnerName: p.claim.partner.companyName, bookingReference: p.claim.booking.reference, amountPaise: num(p.amountPaise), reference: p.reference, paidAt: p.paidAt, createdAt: p.createdAt })),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/* ───────────────────────── claim lifecycle ───────────────────────── */

async function loadClaimForUpdate(tx: Tx, id: string, scope: Prisma.CommissionClaimWhereInput = {}) {
  await lockClaim(tx, id);
  const claim = await tx.commissionClaim.findFirst({ where: { id, ...scope }, include: { events: { select: { kind: true, note: true, deltaPaise: true } }, payouts: { select: { amountPaise: true } } } });
  if (!claim) throw notFound("Claim");
  const net = claim.amountPaise + claim.events.reduce((n, e) => n + e.deltaPaise, 0n);
  const paid = claim.payouts.reduce((n, p) => n + p.amountPaise, 0n);
  return { claim, net, paid };
}

function triggerGate(claim: { snapshot: unknown; events: { kind: string; note: string | null }[] }): string | null {
  const snap = claim.snapshot as { trigger?: string; milestones?: Milestone[] | null };
  if (!snap.trigger || snap.trigger === "BOOKING") return null;
  const met = new Set(claim.events.filter((e) => e.kind === "trigger_met").map((e) => (e.note ?? "").trim().toLowerCase()));
  if (snap.trigger === "AGREEMENT") return met.size > 0 ? null : "The agreement-for-sale trigger has not been recorded yet";
  const pending = (snap.milestones ?? []).filter((m) => !met.has(m.name.trim().toLowerCase()));
  return pending.length === 0 ? null : `Milestones not yet reached: ${pending.map((m) => m.name).join(", ")}`;
}

async function transitionClaim(tx: Tx, claimId: string, from: ClaimStatus[], to: ClaimStatus, data: Prisma.CommissionClaimUpdateManyMutationInput = {}) {
  const { count } = await tx.commissionClaim.updateMany({ where: { id: claimId, status: { in: from } }, data: { status: to, ...data } });
  if (count === 0) throw conflict("This claim was changed by someone else. Reload and try again.");
}

async function runClaimAction(actor: Actor, who: { partnerId: string } | null, id: string, raw: unknown, ctx: RequestCtx) {
  const input = claimActionSchema.parse(raw);
  const scope: Prisma.CommissionClaimWhereInput = who ? { partnerId: who.partnerId } : {};
  const meta = { requestId: ctx.requestId, ip: ctx.ip };

  return db.$transaction(async (tx) => {
    const { claim, net, paid } = await loadClaimForUpdate(tx, id, scope);
    const log = (action: string, extra?: Prisma.InputJsonObject) => audit({ actorId: actor.userId, action, resource: "commission_claim", resourceId: id, meta: { from: claim.status, ...extra }, ...meta }, tx);

    switch (input.action) {
      case "submit": {
        if (who) {
          if (claim.status !== "DRAFT") throw conflict("Only a draft claim can be submitted");
        } else {
          authorize(actor, "commission:claim:submit");
          if (claim.status !== "DRAFT") throw conflict("Only a draft claim can be submitted");
        }
        const gate = triggerGate(claim);
        if (gate) throw conflict(gate);
        await transitionClaim(tx, id, ["DRAFT"], "SUBMITTED", { submittedById: actor.userId });
        await tx.commissionEvent.create({ data: { claimId: id, kind: "submitted", actorId: actor.userId } });
        await log("commission.claim.submit");
        await notifyRoles(["FINANCE_APPROVER"], { kind: "commission.review", title: "A commission claim awaits approval", href: `/admin/finance/claims/${id}`, dedupeKey: `claim:${id}:submitted` }, tx);
        return { status: "SUBMITTED" as const };
      }
      case "trigger_met": {
        authorize(actor, "commission:claim:submit");
        if (claim.status !== "DRAFT") throw conflict("Triggers can only be recorded on a draft claim");
        const snap = claim.snapshot as { trigger?: string; milestones?: Milestone[] | null };
        let label = "agreement";
        if (snap.trigger === "MILESTONE") {
          const m = (snap.milestones ?? []).find((x) => x.name.trim().toLowerCase() === (input.milestone ?? "").trim().toLowerCase());
          if (!m) bad("milestone", "Choose one of the milestones defined in the rule");
          label = m.name;
        } else if (snap.trigger === "BOOKING") throw conflict("This claim is triggered by the booking confirmation");
        if (claim.events.some((e) => e.kind === "trigger_met" && (e.note ?? "").toLowerCase() === label.toLowerCase())) throw conflict("This trigger is already recorded");
        await tx.commissionEvent.create({ data: { claimId: id, kind: "trigger_met", actorId: actor.userId, note: label } });
        await log("commission.claim.trigger_met", { label });
        return { status: claim.status };
      }
      case "approve":
      case "reject": {
        authorize(actor, "commission:claim:approve");
        assertNotSelfApproval(actor, claim.submittedById);
        if (claim.status !== "SUBMITTED") throw conflict("Only a submitted claim can be reviewed");
        if (input.action === "approve") {
          await transitionClaim(tx, id, ["SUBMITTED"], "APPROVED", { approvedById: actor.userId, approvedAt: new Date() });
          await tx.commissionEvent.create({ data: { claimId: id, kind: "approved", actorId: actor.userId, note: input.note || null } });
        } else {
          await transitionClaim(tx, id, ["SUBMITTED"], "REJECTED");
          await tx.commissionEvent.create({ data: { claimId: id, kind: "rejected", actorId: actor.userId, note: input.reason } });
        }
        await log(`commission.claim.${input.action}`);
        const partnerUser = await tx.partnerProfile.findUnique({ where: { id: claim.partnerId }, select: { userId: true } });
        if (partnerUser) {
          await createNotification({ userId: partnerUser.userId, kind: "commission.decision", title: `Your commission claim was ${input.action === "approve" ? "approved" : "rejected"}`, href: `/partner/commissions/${id}`, dedupeKey: `claim:${id}:${input.action}` }, tx);
        }
        return { status: input.action === "approve" ? ("APPROVED" as const) : ("REJECTED" as const) };
      }
      case "invoice": {
        authorize(actor, "commission:claim:approve");
        if (claim.status !== "APPROVED") throw conflict("Only an approved claim can be invoiced");
        const rate = await taxRateBps(tx);
        const tax = applyBps(net, rate);
        try {
          await tx.invoiceRecord.create({ data: { claimId: id, number: input.number, amountPaise: net, taxPaise: tax } });
        } catch (e) {
          if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") bad("number", "This invoice number is already recorded for the claim");
          throw e;
        }
        await transitionClaim(tx, id, ["APPROVED"], "INVOICED");
        await tx.commissionEvent.create({ data: { claimId: id, kind: "invoiced", actorId: actor.userId, note: `Invoice ${input.number}; tax at ${rate} bps (pending professional confirmation)` } });
        await log("commission.claim.invoice", { number: input.number, taxBps: rate });
        return { status: "INVOICED" as const };
      }
      case "adjust": {
        authorize(actor, "commission:claim:approve");
        assertNotSelfApproval(actor, claim.submittedById);
        if (!["SUBMITTED", "APPROVED", "INVOICED"].includes(claim.status)) throw conflict("Adjustments are only possible before payment");
        const delta = BigInt(input.deltaPaise);
        if (net + delta < 0n) bad("deltaPaise", "The adjustment would make the claim negative");
        if (net + delta < paid) bad("deltaPaise", "The adjustment would drop the claim below what has been paid");
        await tx.commissionEvent.create({ data: { claimId: id, kind: "adjustment", deltaPaise: delta, actorId: actor.userId, note: input.note } });
        await log("commission.claim.adjust", { deltaPaise: input.deltaPaise });
        return { status: claim.status };
      }
      case "reverse": {
        authorize(actor, "commission:claim:approve");
        assertNotSelfApproval(actor, claim.submittedById);
        if (!["APPROVED", "INVOICED", "PAID"].includes(claim.status)) throw conflict("Only an approved, invoiced or paid claim can be reversed");
        await transitionClaim(tx, id, ["APPROVED", "INVOICED", "PAID"], "REVERSED");
        await tx.commissionEvent.create({ data: { claimId: id, kind: "reversed", deltaPaise: -net, actorId: actor.userId, note: input.reason } });
        await log("commission.claim.reverse", { reversedPaise: Number(net), paidPaise: Number(paid) });
        return { status: "REVERSED" as const };
      }
    }
  });
}

export async function actOnClaimStaff(actor: Actor | null, id: string, raw: unknown, ctx: RequestCtx = {}) {
  const probe = claimActionSchema.parse(raw);
  if (probe.action === "submit" || probe.action === "trigger_met") authorize(actor, "commission:claim:submit");
  else authorize(actor, "commission:claim:approve");
  return runClaimAction(actor!, null, id, raw, ctx);
}

export async function submitPartnerClaim(actor: Actor | null, id: string, ctx: RequestCtx = {}) {
  const partnerId = await requireApprovedPartner(actor);
  await rateLimit(`claim-submit:${partnerId}`, 60, 3600);
  return runClaimAction(actor!, { partnerId }, id, { action: "submit" }, ctx);
}

export async function recordPayout(actor: Actor | null, raw: unknown, ctx: RequestCtx = {}) {
  authorize(actor, "payout:approve");
  const input = payoutSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const { claim, net, paid } = await loadClaimForUpdate(tx, input.claimId);
    assertNotSelfApproval(actor, claim.submittedById);
    if (claim.status !== "INVOICED") throw conflict("A payout can only be recorded against an invoiced claim");
    const amount = BigInt(input.amountPaise);
    const remaining = net - paid;
    if (amount > remaining) bad("amountPaise", `The amount exceeds the outstanding balance (${paiseToRupeeString(remaining)} INR)`);
    if (input.paidAt.getTime() > Date.now() + 86_400_000) bad("paidAt", "The payment date cannot be in the future");
    const payout = await tx.payoutRecord.create({ data: { claimId: claim.id, amountPaise: amount, reference: input.reference, approvedById: actor.userId, paidAt: input.paidAt } });
    await tx.commissionEvent.create({ data: { claimId: claim.id, kind: "payout_recorded", actorId: actor.userId, note: `${paiseToRupeeString(amount)} INR, ref ${input.reference}` } });
    const settled = amount === remaining;
    if (settled) await transitionClaim(tx, claim.id, ["INVOICED"], "PAID");
    await audit({ actorId: actor.userId, action: "commission.payout.record", resource: "commission_claim", resourceId: claim.id, meta: { payoutId: payout.id, amountPaise: input.amountPaise, settled }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    if (settled) {
      const partnerUser = await tx.partnerProfile.findUnique({ where: { id: claim.partnerId }, select: { userId: true } });
      if (partnerUser) await createNotification({ userId: partnerUser.userId, kind: "commission.paid", title: "A commission payout was recorded", href: `/partner/commissions/${claim.id}`, dedupeKey: `claim:${claim.id}:paid` }, tx);
    }
    return { payoutId: payout.id, status: settled ? ("PAID" as const) : ("INVOICED" as const) };
  });
}

export async function financeOverview(actor: Actor | null) {
  authorize(actor, "finance:read");
  const [claims, rules, pendingVersions] = await Promise.all([
    db.commissionClaim.groupBy({ by: ["status"], _count: { _all: true } }),
    db.commissionRule.count({ where: { enabled: true } }),
    db.commissionRuleVersion.count({ where: { approvedById: null } }),
  ]);
  const counts: Record<string, number> = Object.fromEntries(ALL_CLAIM_STATUSES.map((s) => [s, 0]));
  for (const g of claims) counts[g.status] = g._count._all;
  return { counts, enabledRules: rules, versionsAwaitingApproval: pendingVersions };
}
