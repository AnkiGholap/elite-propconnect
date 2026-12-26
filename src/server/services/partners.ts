import "server-only";
import { randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { PartnerStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { assertNotSelfApproval, authorize, ForbiddenError, isStaff, UnauthorizedError, type Actor } from "@/server/permissions";
import { HttpError, conflict, notFound } from "@/server/security/api";
import { rateLimit } from "@/server/security/rate-limit";
import { getStorage, validateUpload } from "@/server/storage";
import { scanUpload, scannerStatus } from "@/server/integrations/scanner";
import { createNotification, notifyRoles } from "@/server/services/notifications";
import {
  CURRENT_AGREEMENT_VERSION,
  KYC_ALLOWED_MIME,
  KYC_DOC_TYPES,
  KYC_MAX_BYTES,
  KYC_MAX_DOCS,
  partnerProfileSchema,
  partnerProfileUpdateSchema,
  registerPartnerSchema,
} from "@/features/partners/schema";
import { parseSnapshot, toPartnerProject, type PartnerProject } from "@/features/partners/projects";
import { z } from "zod";

/**
 * Partner service.
 *
 * Partner-facing (scoped to actor.partnerId, never accepts a partner id from the caller):
 *   registerPartner, getOwnPartner, updateOwnPartner, uploadKycDocument, deleteKycDocument, acceptAgreement,
 *   submitForReview, listPartnerProjects, getPartnerProject, readPartnerProjectDocument
 * Staff-facing (explicit permission, separation of duties on the partner's own user):
 *   listPartners / getPartnerForReview            partner:read
 *   approvePartner / rejectPartner / requestPartnerChanges / verifyKycDocument / rejectKycDocument / readKycDocument   partner:review
 *   suspendPartner / reinstatePartner             partner:suspend
 */

export type RequestCtx = { ip?: string | null; requestId?: string | null };

const EDITABLE = ["DRAFT", "CHANGES_REQUESTED"] as const;
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function newReferralCode() {
  const bytes = randomBytes(8);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

/** Resolves the caller's approved partner id from the database (not from the cached session) or throws 403. */
export async function requireApprovedPartner(actor: Actor | null): Promise<string> {
  if (!actor) throw new UnauthorizedError();
  if (!actor.partnerId) throw new ForbiddenError("Partner account required");
  const p = await db.partnerProfile.findUnique({ where: { id: actor.partnerId }, select: { userId: true, status: true } });
  if (!p || p.userId !== actor.userId) throw new ForbiddenError("Partner account required");
  if (p.status !== "APPROVED") throw new ForbiddenError("Partner account is not approved");
  return actor.partnerId;
}

async function requireOwnPartner(actor: Actor | null) {
  if (!actor) throw new UnauthorizedError();
  if (!actor.partnerId) throw new ForbiddenError("Partner account required");
  const p = await db.partnerProfile.findFirst({ where: { id: actor.partnerId, userId: actor.userId } });
  if (!p) throw new ForbiddenError("Partner account required");
  return p;
}

const notifyReviewers = (title: string, body: string, partnerId: string, dedupeKey: string) =>
  notifyRoles(["SUPER_ADMIN", "OPERATIONS_ADMIN"], { kind: "partner.review", title, body, href: `/admin/partners/${partnerId}`, dedupeKey }).catch(() => 0);

/* ───────────────────────── onboarding ───────────────────────── */

export async function registerPartner(actor: Actor | null, raw: unknown, ctx: RequestCtx = {}) {
  if (!actor) throw new UnauthorizedError();
  if (isStaff(actor)) throw new ForbiddenError("Staff accounts cannot register as channel partners");
  const input = registerPartnerSchema.parse(raw);
  await rateLimit(`partner-register:${actor.userId}`, 5, 3600);
  if (actor.partnerId) throw conflict("A partner profile already exists for this account");

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const profile = await db.$transaction(async (tx) => {
        const created = await tx.partnerProfile.create({
          data: {
            userId: actor.userId,
            companyName: input.companyName,
            contactName: input.contactName,
            phone: input.phone,
            city: input.city,
            serviceRegions: input.serviceRegions,
            reraNumber: input.reraNumber || null,
            referralCode: newReferralCode(),
            consentAt: new Date(),
            status: "DRAFT",
          },
        });
        await audit({ actorId: actor.userId, action: "partner.register", resource: "partner", resourceId: created.id, requestId: ctx.requestId, ip: ctx.ip }, tx);
        return created;
      });
      return { id: profile.id, status: profile.status, referralCode: profile.referralCode };
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002") throw e;
      if (await db.partnerProfile.findUnique({ where: { userId: actor.userId }, select: { id: true } })) {
        throw conflict("A partner profile already exists for this account");
      }
    }
  }
  throw new HttpError(503, "unavailable", "Could not allocate a referral code. Please try again.");
}

export async function getOwnPartner(actor: Actor | null) {
  const p = await requireOwnPartner(actor);
  const [kyc, agreements, user] = await Promise.all([
    db.partnerKycDocument.findMany({
      where: { partnerId: p.id },
      select: { id: true, docType: true, mimeType: true, sizeBytes: true, status: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    db.partnerAgreement.findMany({ where: { partnerId: p.id }, select: { version: true, acceptedAt: true }, orderBy: { acceptedAt: "desc" } }),
    db.user.findUnique({ where: { id: p.userId }, select: { email: true } }),
  ]);
  return {
    id: p.id,
    status: p.status,
    companyName: p.companyName,
    contactName: p.contactName,
    phone: p.phone,
    city: p.city,
    serviceRegions: p.serviceRegions,
    reraNumber: p.reraNumber,
    referralCode: p.referralCode,
    reviewNote: p.status === "CHANGES_REQUESTED" || p.status === "REJECTED" || p.status === "SUSPENDED" ? p.reviewNote : null,
    reviewedAt: p.reviewedAt,
    email: user?.email ?? null,
    kyc,
    agreements,
    agreementAccepted: agreements.some((a) => a.version === CURRENT_AGREEMENT_VERSION),
    currentAgreementVersion: CURRENT_AGREEMENT_VERSION,
    scanner: scannerStatus(),
  };
}

export async function updateOwnPartner(actor: Actor | null, raw: unknown, ctx: RequestCtx = {}) {
  const p = await requireOwnPartner(actor);
  const input = partnerProfileUpdateSchema.parse(raw);
  const editable = (EDITABLE as readonly string[]).includes(p.status);
  if (!editable && p.status !== "APPROVED") throw conflict("The profile cannot be edited in its current state");
  const data: Prisma.PartnerProfileUpdateInput = editable
    ? {
        ...(input.companyName !== undefined ? { companyName: input.companyName } : {}),
        ...(input.reraNumber !== undefined ? { reraNumber: input.reraNumber || null } : {}),
      }
    : {};
  if (input.contactName !== undefined) data.contactName = input.contactName;
  if (input.phone !== undefined) data.phone = input.phone;
  if (input.city !== undefined) data.city = input.city;
  if (input.serviceRegions !== undefined) data.serviceRegions = input.serviceRegions;
  const updated = await db.partnerProfile.update({ where: { id: p.id }, data });
  await audit({ actorId: actor!.userId, action: "partner.profile_update", resource: "partner", resourceId: p.id, meta: { fields: Object.keys(data) }, requestId: ctx.requestId, ip: ctx.ip });
  return { id: updated.id, status: updated.status };
}

export async function uploadKycDocument(actor: Actor | null, input: { bytes: Buffer; declaredMime: string; docType: string }, ctx: RequestCtx = {}) {
  const p = await requireOwnPartner(actor);
  if (!(EDITABLE as readonly string[]).includes(p.status)) throw conflict("Documents can only be added while your application is a draft or changes are requested");
  const docType = z.enum(KYC_DOC_TYPES).parse(input.docType);
  await rateLimit(`partner-kyc:${p.id}`, 20, 3600);
  const { mime, ext } = validateUpload(input.bytes, input.declaredMime, { maxBytes: KYC_MAX_BYTES, allow: KYC_ALLOWED_MIME });
  if ((await db.partnerKycDocument.count({ where: { partnerId: p.id } })) >= KYC_MAX_DOCS) throw conflict("Document limit reached");

  const stored = await getStorage().put({ bytes: input.bytes, mimeType: mime, prefix: `kyc/${p.id}`, ext, isPublic: false });
  let doc;
  try {
    doc = await db.partnerKycDocument.create({
      data: { partnerId: p.id, docType, storageKey: stored.key, mimeType: mime, sizeBytes: stored.sizeBytes, status: "PENDING_SCAN" },
    });
  } catch (e) {
    await getStorage().delete(stored.key);
    throw e;
  }
  const scan = await scanUpload(input.bytes).catch((): Awaited<ReturnType<typeof scanUpload>> => ({ status: "error", reason: "Scan failed" }));
  let status = doc.status;
  if (scan.status === "clean") status = "PENDING_REVIEW";
  else if (scan.status === "infected") status = "REJECTED";
  if (status !== doc.status) doc = await db.partnerKycDocument.update({ where: { id: doc.id }, data: { status } });
  await audit({ actorId: actor!.userId, action: "partner.kyc_upload", resource: "partner_kyc", resourceId: doc.id, meta: { docType, scan: scan.status }, requestId: ctx.requestId, ip: ctx.ip });
  return { id: doc.id, docType: doc.docType, status: doc.status, scan: scan.status };
}

export async function deleteKycDocument(actor: Actor | null, docId: string, ctx: RequestCtx = {}) {
  const p = await requireOwnPartner(actor);
  if (!(EDITABLE as readonly string[]).includes(p.status)) throw conflict("Documents can no longer be removed");
  const doc = await db.partnerKycDocument.findFirst({ where: { id: docId, partnerId: p.id } });
  if (!doc) throw notFound("Document");
  if (doc.status === "VERIFIED") throw conflict("A verified document cannot be removed");
  await db.partnerKycDocument.delete({ where: { id: doc.id } });
  await getStorage().delete(doc.storageKey);
  await audit({ actorId: actor!.userId, action: "partner.kyc_delete", resource: "partner_kyc", resourceId: doc.id, requestId: ctx.requestId, ip: ctx.ip });
}

export async function acceptAgreement(actor: Actor | null, version: string, ctx: RequestCtx = {}) {
  const p = await requireOwnPartner(actor);
  if (version !== CURRENT_AGREEMENT_VERSION) throw new HttpError(422, "validation_error", "Agreement version is out of date", { version: "Reload the page to see the current agreement" });
  if (!["DRAFT", "CHANGES_REQUESTED", "APPROVED"].includes(p.status)) throw conflict("The agreement cannot be accepted in the current state");
  await db.partnerAgreement.createMany({
    data: [{ partnerId: p.id, version, acceptedAt: new Date(), ipAddress: ctx.ip ?? null }],
    skipDuplicates: true,
  });
  await audit({ actorId: actor!.userId, action: "partner.agreement_accept", resource: "partner", resourceId: p.id, meta: { version }, requestId: ctx.requestId, ip: ctx.ip });
  return { version };
}

export async function submitForReview(actor: Actor | null, ctx: RequestCtx = {}) {
  const p = await requireOwnPartner(actor);
  if (!(EDITABLE as readonly string[]).includes(p.status)) throw conflict("This application has already been submitted");
  const complete = partnerProfileSchema.safeParse({ ...p, reraNumber: p.reraNumber ?? "" });
  const fields: Record<string, string> = {};
  if (!complete.success) for (const i of complete.error.issues) fields[i.path.join(".") || "_"] ??= i.message;
  if (!p.consentAt) fields.consent = "Consent to the partner terms is missing";
  if ((await db.partnerAgreement.count({ where: { partnerId: p.id, version: CURRENT_AGREEMENT_VERSION } })) === 0) fields.agreement = "Accept the partner agreement before submitting";
  if ((await db.partnerKycDocument.count({ where: { partnerId: p.id, status: { not: "REJECTED" } } })) === 0) fields.kyc = "Upload at least one KYC document";
  if (Object.keys(fields).length) throw new HttpError(422, "validation_error", "The application is incomplete", fields);

  const res = await db.partnerProfile.updateMany({ where: { id: p.id, status: { in: [...EDITABLE] } }, data: { status: "PENDING_REVIEW", reviewNote: null } });
  if (res.count === 0) throw conflict("This application has already been submitted");
  await audit({ actorId: actor!.userId, action: "partner.submit", resource: "partner", resourceId: p.id, requestId: ctx.requestId, ip: ctx.ip });
  await notifyReviewers("Partner application to review", p.companyName, p.id, `partner:${p.id}:submitted:${Date.now()}`);
  return { status: "PENDING_REVIEW" as const };
}

/* ───────────────────────── staff review ───────────────────────── */

export async function listPartners(actor: Actor | null, opts: { status?: string; q?: string; cursor?: string; limit?: number } = {}) {
  authorize(actor, "partner:read");
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 50);
  const status = z.enum(["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "APPROVED", "REJECTED", "SUSPENDED"]).optional().parse(opts.status || undefined);
  const q = opts.q?.trim();
  const rows = await db.partnerProfile.findMany({
    where: {
      ...(status ? { status } : {}),
      ...(q ? { OR: [{ companyName: { contains: q, mode: "insensitive" } }, { contactName: { contains: q, mode: "insensitive" } }, { referralCode: q.toUpperCase() }] } : {}),
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
  });
  const items = rows.slice(0, limit);
  return { items, nextCursor: rows.length > limit ? items[items.length - 1]!.id : null };
}

export async function getPartnerForReview(actor: Actor | null, id: string) {
  authorize(actor, "partner:read");
  const p = await db.partnerProfile.findUnique({
    where: { id },
    include: {
      user: { select: { email: true, name: true } },
      kycDocuments: { select: { id: true, docType: true, mimeType: true, sizeBytes: true, status: true, createdAt: true }, orderBy: { createdAt: "asc" } },
      agreements: { orderBy: { acceptedAt: "desc" } },
    },
  });
  if (!p) throw notFound("Partner");
  return { ...p, scanner: scannerStatus() };
}

async function kycRequired() {
  const s = await db.appSetting.findUnique({ where: { key: "partner.kycRequired" } });
  return s?.value !== false;
}

async function decide(
  actor: Actor | null,
  partnerId: string,
  opts: { permission: "partner:review" | "partner:suspend"; from: PartnerStatus[]; to: "APPROVED" | "REJECTED" | "CHANGES_REQUESTED" | "SUSPENDED"; action: string; note?: string; title: string },
  ctx: RequestCtx,
) {
  authorize(actor, opts.permission);
  const p = await db.partnerProfile.findUnique({ where: { id: partnerId } });
  if (!p) throw notFound("Partner");
  assertNotSelfApproval(actor, p.userId);
  if (!opts.from.includes(p.status)) throw conflict(`Cannot move a ${p.status.toLowerCase().replace("_", " ")} partner to ${opts.to.toLowerCase().replace("_", " ")}`);

  if (opts.to === "APPROVED" && p.status === "PENDING_REVIEW") {
    if ((await db.partnerAgreement.count({ where: { partnerId, version: CURRENT_AGREEMENT_VERSION } })) === 0) throw conflict("The partner has not accepted the current agreement");
    if ((await kycRequired()) && (await db.partnerKycDocument.count({ where: { partnerId, status: "VERIFIED" } })) === 0) {
      throw conflict("At least one KYC document must be verified (which requires a clean malware scan) before approval");
    }
  }

  await db.$transaction(async (tx) => {
    const res = await tx.partnerProfile.updateMany({
      where: { id: partnerId, status: { in: opts.from } },
      data: { status: opts.to, reviewNote: opts.note ?? null, reviewedById: actor.userId, reviewedAt: new Date() },
    });
    if (res.count === 0) throw conflict("The partner status changed. Reload and try again.");
    await audit({ actorId: actor.userId, action: opts.action, resource: "partner", resourceId: partnerId, meta: { from: p.status, to: opts.to, note: opts.note ?? null }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    await createNotification(
      { userId: p.userId, kind: "partner.status", title: opts.title, body: opts.note ?? null, href: "/partner", dedupeKey: `partner:${partnerId}:${opts.to}:${Date.now()}` },
      tx,
    );
  });
  return { id: partnerId, status: opts.to };
}

export const approvePartner = (actor: Actor | null, id: string, ctx: RequestCtx = {}) =>
  decide(actor, id, { permission: "partner:review", from: ["PENDING_REVIEW"], to: "APPROVED", action: "partner.approve", title: "Your partner application is approved" }, ctx);

export const rejectPartner = (actor: Actor | null, id: string, raw: unknown, ctx: RequestCtx = {}) =>
  decide(actor, id, { permission: "partner:review", from: ["PENDING_REVIEW"], to: "REJECTED", action: "partner.reject", note: z.object({ note: z.string().trim().min(5).max(1000) }).parse(raw).note, title: "Your partner application was not approved" }, ctx);

export const requestPartnerChanges = (actor: Actor | null, id: string, raw: unknown, ctx: RequestCtx = {}) =>
  decide(actor, id, { permission: "partner:review", from: ["PENDING_REVIEW"], to: "CHANGES_REQUESTED", action: "partner.request_changes", note: z.object({ note: z.string().trim().min(5).max(1000) }).parse(raw).note, title: "Changes requested on your partner application" }, ctx);

export const suspendPartner = (actor: Actor | null, id: string, raw: unknown, ctx: RequestCtx = {}) =>
  decide(actor, id, { permission: "partner:suspend", from: ["APPROVED"], to: "SUSPENDED", action: "partner.suspend", note: z.object({ note: z.string().trim().min(5).max(1000) }).parse(raw).note, title: "Your partner account is suspended" }, ctx);

export const reinstatePartner = (actor: Actor | null, id: string, ctx: RequestCtx = {}) =>
  decide(actor, id, { permission: "partner:suspend", from: ["SUSPENDED"], to: "APPROVED", action: "partner.reinstate", title: "Your partner account is reinstated" }, ctx);

/** Verifies a KYC document. Re-scans first: no scanner verdict of "clean" means the document cannot be verified. */
export async function verifyKycDocument(actor: Actor | null, docId: string, ctx: RequestCtx = {}) {
  authorize(actor, "partner:review");
  const doc = await db.partnerKycDocument.findUnique({ where: { id: docId }, include: { partner: { select: { userId: true } } } });
  if (!doc) throw notFound("Document");
  assertNotSelfApproval(actor, doc.partner.userId);
  if (doc.status === "REJECTED") throw conflict("A rejected document cannot be verified");
  const file = await getStorage().get(doc.storageKey);
  if (!file) throw conflict("The stored file is missing; ask the partner to upload it again");
  const scan = await scanUpload(file.bytes);
  if (scan.status === "infected") {
    await db.partnerKycDocument.update({ where: { id: doc.id }, data: { status: "REJECTED" } });
    await audit({ actorId: actor.userId, action: "partner.kyc_infected", resource: "partner_kyc", resourceId: doc.id, meta: { signature: scan.signature }, requestId: ctx.requestId, ip: ctx.ip });
    throw conflict("The malware scan flagged this file; it has been rejected");
  }
  if (scan.status !== "clean") {
    throw new HttpError(409, "scan_unavailable", `Cannot verify: the document has not passed a malware scan (${scan.reason}). It stays pending scan.`);
  }
  await db.partnerKycDocument.update({ where: { id: doc.id }, data: { status: "VERIFIED" } });
  await audit({ actorId: actor.userId, action: "partner.kyc_verify", resource: "partner_kyc", resourceId: doc.id, requestId: ctx.requestId, ip: ctx.ip });
  return { id: doc.id, status: "VERIFIED" as const };
}

export async function rejectKycDocument(actor: Actor | null, docId: string, ctx: RequestCtx = {}) {
  authorize(actor, "partner:review");
  const res = await db.partnerKycDocument.updateMany({ where: { id: docId, status: { not: "VERIFIED" } }, data: { status: "REJECTED" } });
  if (res.count === 0) throw notFound("Document");
  await audit({ actorId: actor.userId, action: "partner.kyc_reject", resource: "partner_kyc", resourceId: docId, requestId: ctx.requestId, ip: ctx.ip });
}

/** Returns the private KYC file for an authorised reviewer and records the access. */
export async function readKycDocument(actor: Actor | null, docId: string, ctx: RequestCtx = {}) {
  authorize(actor, "partner:review");
  const doc = await db.partnerKycDocument.findUnique({ where: { id: docId } });
  if (!doc) throw notFound("Document");
  const file = await getStorage().get(doc.storageKey);
  if (!file) throw notFound("File");
  await audit({ actorId: actor.userId, action: "partner.kyc_read", resource: "partner_kyc", resourceId: doc.id, requestId: ctx.requestId, ip: ctx.ip });
  return { bytes: file.bytes, mimeType: doc.mimeType, docType: doc.docType };
}

/* ───────────────────────── project access ───────────────────────── */

const publishedWhere = { status: "PUBLISHED", deletedAt: null, publishedVersionId: { not: null } } as const;

export async function listPartnerProjects(actor: Actor | null, opts: { q?: string; city?: string } = {}) {
  await requireApprovedPartner(actor);
  const rows = await db.project.findMany({
    where: publishedWhere,
    select: { id: true, publishedAt: true, publishedVersion: { select: { snapshot: true } } },
    orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
    take: 300,
  });
  const q = opts.q?.trim().toLowerCase();
  const city = opts.city?.trim().toLowerCase();
  const items: PartnerProject[] = [];
  for (const r of rows) {
    const snap = parseSnapshot(r.publishedVersion?.snapshot);
    if (!snap) continue;
    const view = toPartnerProject(snap);
    if (city && view.location.city.toLowerCase() !== city) continue;
    if (q && !`${view.name} ${view.location.locality} ${view.location.city}`.toLowerCase().includes(q)) continue;
    items.push({ ...view, id: r.id, publishedAt: r.publishedAt });
  }
  return items;
}

export async function getPartnerProject(actor: Actor | null, id: string): Promise<PartnerProject> {
  await requireApprovedPartner(actor);
  const r = await db.project.findFirst({
    where: { id, ...publishedWhere },
    select: { id: true, publishedAt: true, publishedVersion: { select: { snapshot: true } } },
  });
  const snap = r ? parseSnapshot(r.publishedVersion?.snapshot) : null;
  if (!r || !snap) throw notFound("Project");
  return { ...toPartnerProject(snap), id: r.id, publishedAt: r.publishedAt };
}

export async function readPartnerProjectDocument(actor: Actor | null, projectId: string, index: number) {
  await requireApprovedPartner(actor);
  const r = await db.project.findFirst({ where: { id: projectId, ...publishedWhere }, select: { publishedVersion: { select: { snapshot: true } } } });
  const snap = r ? parseSnapshot(r.publishedVersion?.snapshot) : null;
  const doc = snap?.documents[index];
  if (!doc || doc.visibility === "INTERNAL") throw notFound("Document");
  const file = await getStorage().get(doc.storageKey);
  if (!file) throw notFound("Document");
  return { bytes: file.bytes, mimeType: doc.mimeType, title: doc.title };
}
