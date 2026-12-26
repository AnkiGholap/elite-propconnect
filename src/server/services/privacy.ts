import "server-only";
import { createHash } from "node:crypto";
import { Prisma, type ConsentType } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, type Actor } from "@/server/permissions";
import { HttpError, notFound } from "@/server/security/api";
import { rateLimit } from "@/server/security/rate-limit";
import { normalizeEmail, normalizePhone } from "@/features/public/contact-key";
import {
  DEFAULT_RETENTION_DAYS,
  PRIVACY_REQUEST_ACK,
  encodeStatus,
  parseStatus,
  retentionSchema,
  type PublicRequestInput,
  type RequestState,
  type RequestType,
} from "@/features/privacy/schema";
import type { Ctx } from "./projects";

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const CHANNELS: ConsentType[] = ["CONTACT", "MARKETING_EMAIL", "MARKETING_WHATSAPP"];
const RETENTION_KEY = "privacy.retentionDays";

function salt() {
  const s = process.env.PRIVACY_HASH_SALT || process.env.BETTER_AUTH_SECRET;
  if (!s) throw new HttpError(500, "internal_error", "Privacy hash salt is not configured");
  return s;
}
export const anonymisedKey = (leadId: string) => `deleted:${sha256(`${salt()}:${leadId}`).slice(0, 40)}`;

/** Identical response regardless of whether any lead matches, so the form cannot be used to probe for people. */
export async function submitPrivacyRequest(input: PublicRequestInput, ctx: { ip: string; requestId?: string }) {
  const ack = { ok: true as const, message: PRIVACY_REQUEST_ACK };
  if (input.website) return ack;
  const subjectKey = normalizePhone(input.contact) ?? normalizeEmail(input.contact)!;
  await rateLimit(`pub:privacy:ip:${ctx.ip}`, 10, 3600);
  await rateLimit(`pub:privacy:contact:${sha256(subjectKey).slice(0, 32)}`, 3, 3600);
  const row = await db.deletionRequest.create({
    data: { subjectKey, contact: input.contact.trim(), status: encodeStatus("OPEN", input.type) },
    select: { id: true },
  });
  await audit({ action: "privacy.request.received", resource: "DeletionRequest", resourceId: row.id, meta: { type: input.type }, requestId: ctx.requestId, ip: ctx.ip });
  return ack;
}

type RequestRow = { id: string; subjectKey: string; contact: string; status: string; handledById: string | null; createdAt: Date; completedAt: Date | null };
function requestView(r: RequestRow) {
  const { state, type } = parseStatus(r.status);
  return { id: r.id, contact: r.contact, subjectKey: r.subjectKey, state, type, handledById: r.handledById, createdAt: r.createdAt, completedAt: r.completedAt };
}

export async function listPrivacyRequests(actor: Actor | null, q: { state?: RequestState; type?: RequestType; page?: number } = {}) {
  authorize(actor, "lead:write");
  const page = Math.max(1, q.page ?? 1);
  const pageSize = 20;
  const where: Prisma.DeletionRequestWhereInput =
    q.state && q.type
      ? { status: encodeStatus(q.state, q.type) }
      : q.state
        ? { status: { startsWith: `${q.state}:` } }
        : q.type
          ? { status: { endsWith: `:${q.type}` } }
          : {};
  const [total, rows] = await Promise.all([
    db.deletionRequest.count({ where }),
    db.deletionRequest.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
  ]);
  return { items: rows.map(requestView), total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function getPrivacyRequest(actor: Actor | null, id: string) {
  authorize(actor, "lead:write");
  const r = await db.deletionRequest.findUnique({ where: { id } });
  if (!r) throw notFound("Request");
  const leads = await db.lead.findMany({
    where: { contactKey: r.subjectKey },
    select: { id: true, name: true, email: true, phone: true, status: true, deletedAt: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return { request: requestView(r), leads };
}

async function loadOpen(tx: Prisma.TransactionClient, id: string) {
  const r = await tx.deletionRequest.findUnique({ where: { id } });
  if (!r) throw notFound("Request");
  const v = parseStatus(r.status);
  if (v.state !== "OPEN") throw new HttpError(409, "conflict", "This request has already been closed");
  return { r, type: v.type };
}

const consentRow = (leadId: string | null, subjectKey: string, type: ConsentType, granted: boolean, source: string) => ({
  leadId,
  subjectKey,
  type,
  granted,
  textVersion: "privacy-request",
  source,
});

/** Anonymises PII on a lead; consent evidence and audit records are retained. */
export async function anonymiseLead(tx: Prisma.TransactionClient, leadId: string) {
  const lead = await tx.lead.findUnique({ where: { id: leadId }, select: { id: true } });
  if (!lead) return false;
  await tx.lead.update({
    where: { id: leadId },
    data: {
      name: "Deleted",
      email: null,
      phone: null,
      contactKey: anonymisedKey(leadId),
      notes: null,
      preferences: Prisma.DbNull,
      attribution: Prisma.DbNull,
      deletedAt: new Date(),
    },
  });
  await tx.leadActivity.updateMany({ where: { leadId, body: { not: null } }, data: { body: "[redacted]" } });
  await tx.marketingAttribution.deleteMany({ where: { leadId } });
  return true;
}

export async function runDeletion(actor: Actor | null, requestId: string, note: string | undefined, ctx: Ctx = {}) {
  authorize(actor, "lead:write");
  return db.$transaction(async (tx) => {
    const { r } = await loadOpen(tx, requestId);
    const leads = await tx.lead.findMany({ where: { contactKey: r.subjectKey }, select: { id: true } });
    let count = 0;
    for (const l of leads) {
      for (const t of [...CHANNELS, "DATA_PROCESSING" as const]) await tx.consentRecord.create({ data: consentRow(l.id, r.subjectKey, t, false, "privacy-deletion") });
      if (await anonymiseLead(tx, l.id)) count++;
    }
    await tx.deletionRequest.update({ where: { id: r.id }, data: { status: encodeStatus("DONE", "deletion"), handledById: actor.userId, completedAt: new Date() } });
    await audit({ actorId: actor.userId, action: "privacy.deletion.completed", resource: "DeletionRequest", resourceId: r.id, meta: { leads: count, note: note ?? null }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return { leads: count };
  });
}

export async function runOptOut(actor: Actor | null, requestId: string, note: string | undefined, ctx: Ctx = {}) {
  authorize(actor, "lead:write");
  return db.$transaction(async (tx) => {
    const { r } = await loadOpen(tx, requestId);
    const leads = await tx.lead.findMany({ where: { contactKey: r.subjectKey }, select: { id: true } });
    const targets: (string | null)[] = leads.length ? leads.map((l) => l.id) : [null];
    for (const leadId of targets) for (const t of CHANNELS) await tx.consentRecord.create({ data: consentRow(leadId, r.subjectKey, t, false, "privacy-optout") });
    await tx.deletionRequest.update({ where: { id: r.id }, data: { status: encodeStatus("DONE", "optout"), handledById: actor.userId, completedAt: new Date() } });
    await audit({ actorId: actor.userId, action: "privacy.optout.completed", resource: "DeletionRequest", resourceId: r.id, meta: { leads: leads.length, note: note ?? null }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return { leads: leads.length };
  });
}

export async function rejectRequest(actor: Actor | null, requestId: string, note: string | undefined, ctx: Ctx = {}) {
  authorize(actor, "lead:write");
  if (!note) throw new HttpError(422, "validation_error", "A reason is required", { note: "Explain why the request is being rejected" });
  await db.$transaction(async (tx) => {
    const { r, type } = await loadOpen(tx, requestId);
    await tx.deletionRequest.update({ where: { id: r.id }, data: { status: encodeStatus("REJECTED", type), handledById: actor.userId, completedAt: new Date() } });
    await audit({ actorId: actor.userId, action: "privacy.request.rejected", resource: "DeletionRequest", resourceId: r.id, meta: { note }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
}

/** Builds the JSON data package for an access request; internal staff notes are excluded. */
export async function exportDataPackage(actor: Actor | null, requestId: string, ctx: Ctx = {}) {
  authorize(actor, "lead:write");
  authorize(actor, "lead:export");
  const r = await db.deletionRequest.findUnique({ where: { id: requestId } });
  if (!r) throw notFound("Request");
  const leads = await db.lead.findMany({
    where: { contactKey: r.subjectKey, deletedAt: null },
    include: {
      activities: { select: { kind: true, body: true, createdAt: true }, orderBy: { createdAt: "asc" } },
      interests: { select: { createdAt: true, project: { select: { slug: true } } } },
      visits: { select: { status: true, createdAt: true } },
    },
  });
  const consents = await db.consentRecord.findMany({
    where: { subjectKey: r.subjectKey },
    select: { type: true, granted: true, textVersion: true, source: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  await audit({ actorId: actor.userId, action: "privacy.export.generated", resource: "DeletionRequest", resourceId: r.id, meta: { leads: leads.length }, requestId: ctx.requestId, ip: ctx.ip });
  return {
    generatedAt: new Date().toISOString(),
    subject: r.contact,
    leads: leads.map((l) => ({
      name: l.name,
      email: l.email,
      phone: l.phone,
      source: l.source,
      status: l.status,
      preferences: l.preferences,
      createdAt: l.createdAt,
      activities: l.activities,
      projectInterests: l.interests.map((i) => ({ project: i.project.slug, at: i.createdAt })),
      siteVisits: l.visits,
    })),
    consents,
  };
}

export async function completeAccess(actor: Actor | null, requestId: string, note: string | undefined, ctx: Ctx = {}) {
  authorize(actor, "lead:write");
  await db.$transaction(async (tx) => {
    const { r } = await loadOpen(tx, requestId);
    await tx.deletionRequest.update({ where: { id: r.id }, data: { status: encodeStatus("DONE", "access"), handledById: actor.userId, completedAt: new Date() } });
    await audit({ actorId: actor.userId, action: "privacy.access.completed", resource: "DeletionRequest", resourceId: r.id, meta: { note: note ?? null }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
}

export async function getRetentionDays(): Promise<number> {
  const row = await db.appSetting.findUnique({ where: { key: RETENTION_KEY } });
  const parsed = retentionSchema.safeParse({ retentionDays: row?.value });
  return parsed.success ? parsed.data.retentionDays : DEFAULT_RETENTION_DAYS;
}

export async function getRetentionSettings(actor: Actor | null) {
  authorize(actor, "settings:manage");
  return { retentionDays: await getRetentionDays() };
}

export async function setRetentionDays(actor: Actor | null, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "settings:manage");
  const { retentionDays } = retentionSchema.parse(raw);
  const before = await getRetentionDays();
  await db.appSetting.upsert({ where: { key: RETENTION_KEY }, create: { key: RETENTION_KEY, value: retentionDays }, update: { value: retentionDays } });
  await audit({ actorId: actor.userId, action: "privacy.retention.updated", resource: "AppSetting", resourceId: RETENTION_KEY, meta: { before, after: retentionDays }, requestId: ctx.requestId, ip: ctx.ip });
  return { retentionDays };
}

/** Anonymises LOST leads with no activity inside the retention window. Booked customers are kept for financial records. */
export async function runRetentionSweep(opts: { now?: Date; dryRun?: boolean; retentionDays?: number } = {}) {
  const now = opts.now ?? new Date();
  const days = opts.retentionDays ?? (await getRetentionDays());
  const cutoff = new Date(now.getTime() - days * 86_400_000);
  const candidates = await db.lead.findMany({
    where: { deletedAt: null, status: "LOST", updatedAt: { lt: cutoff }, createdAt: { lt: cutoff }, activities: { none: { createdAt: { gte: cutoff } } } },
    select: { id: true },
    take: 500,
  });
  if (!opts.dryRun) {
    for (const c of candidates) {
      await db.$transaction(async (tx) => {
        await anonymiseLead(tx, c.id);
        await audit({ action: "privacy.retention.anonymised", resource: "Lead", resourceId: c.id, meta: { retentionDays: days } }, tx);
      });
    }
  }
  return { cutoff, retentionDays: days, matched: candidates.length, anonymised: opts.dryRun ? 0 : candidates.length, dryRun: !!opts.dryRun };
}

/** Registers the sweep with the job runner. Pass the runner's registerJobHandler; without one nothing is registered and false is returned. */
export function registerPrivacyJobs(register?: (name: string, handler: () => Promise<unknown>) => void): boolean {
  if (typeof register !== "function") return false;
  register("privacy.retention-sweep", () => runRetentionSweep());
  return true;
}
