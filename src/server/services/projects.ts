import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { assertNotSelfApproval, authorize, type Actor } from "@/server/permissions";
import { HttpError, conflict, notFound } from "@/server/security/api";
import { slugify, type ProjectDraft } from "@/features/projects/schema";
import {
  assetKeyIssues,
  draftInputSchema,
  emptyDraft,
  normalizeDraft,
  parseStrict,
  sameContent,
  validateDraft,
  type DraftInput,
  type DraftValidation,
} from "@/features/projects/draft";
import { availableActions, type ActionMap, type Stage } from "@/features/projects/workflow";

export type Ctx = { requestId?: string | null; ip?: string | null };
type Tx = Prisma.TransactionClient;

const PAGE_SIZE_MAX = 50;

const projectInclude = {
  builder: { select: { id: true, name: true, active: true } },
  currentVersion: { select: { id: true, number: true, status: true, snapshot: true } },
  publishedVersion: { select: { id: true, number: true, status: true, snapshot: true } },
} satisfies Prisma.ProjectInclude;
type LoadedProject = Prisma.ProjectGetPayload<{ include: typeof projectInclude }>;

async function lockAndLoad(tx: Tx, id: string): Promise<LoadedProject> {
  await tx.$queryRaw`SELECT id FROM projects WHERE id = ${id} FOR UPDATE`;
  const p = await tx.project.findUnique({ where: { id }, include: projectInclude });
  if (!p || p.deletedAt) throw notFound("Project");
  return p;
}

function isDirty(p: LoadedProject): boolean {
  if (!p.publishedVersion) return false;
  return !sameContent(normalizeDraft(p.draft), normalizeDraft(p.publishedVersion.snapshot));
}

function stageOf(p: LoadedProject): Stage {
  if (p.status !== "PUBLISHED") return p.status;
  const cur = p.currentVersion;
  if (cur && cur.id !== p.publishedVersionId && (cur.status === "IN_REVIEW" || cur.status === "APPROVED")) return cur.status;
  return isDirty(p) ? "DRAFT" : "PUBLISHED";
}

/** A live project keeps status PUBLISHED while a revision moves through review; its public snapshot never changes meanwhile. */
function revisionStage(p: LoadedProject, stage: "DRAFT" | "IN_REVIEW" | "APPROVED", versionId: string | null): Prisma.ProjectUncheckedUpdateInput {
  if (p.publishedVersionId) return { currentVersionId: stage === "DRAFT" ? p.publishedVersionId : versionId };
  return { status: stage, ...(versionId ? { currentVersionId: versionId } : {}) };
}

async function addVersion(tx: Tx, projectId: string, status: Stage, snapshot: unknown, actorId: string, note?: string | null) {
  const last = await tx.projectVersion.aggregate({ where: { projectId }, _max: { number: true } });
  return tx.projectVersion.create({
    data: {
      projectId,
      number: (last._max.number ?? 0) + 1,
      status,
      snapshot: snapshot as Prisma.InputJsonValue,
      note: note ?? null,
      createdById: actorId,
    },
  });
}

async function emit(tx: Tx, type: string, projectId: string, actor: Actor, ctx: Ctx, payload: Record<string, unknown>) {
  await tx.outboxEvent.create({
    data: { type, resourceId: projectId, actorId: actor.userId, correlationId: ctx.requestId ?? null, payload: payload as Prisma.InputJsonValue },
  });
}

async function slugTaken(tx: Tx, slug: string, projectId: string | null) {
  const p = await tx.project.findFirst({ where: { slug, ...(projectId ? { NOT: { id: projectId } } : {}) }, select: { id: true } });
  const r = await tx.slugRedirect.findFirst({ where: { oldSlug: slug, ...(projectId ? { NOT: { projectId } } : {}) }, select: { id: true } });
  return !!(p || r);
}

export async function uniqueSlug(tx: Tx, name: string, projectId: string | null = null): Promise<string> {
  const base = slugify(name) || "project";
  for (let i = 1; i < 500; i++) {
    const candidate = i === 1 ? base : `${base.slice(0, 76)}-${i}`;
    if (!(await slugTaken(tx, candidate, projectId))) return candidate;
  }
  throw conflict("Could not generate a unique slug");
}

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

async function inTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await db.$transaction(fn, { timeout: 20_000 });
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict("A conflicting record was created at the same time. Please retry.");
    throw e;
  }
}

function fieldsFrom(v: DraftValidation) {
  const fields: Record<string, string> = {};
  for (const i of v.issues) fields[i.path || "_"] ??= i.message;
  return fields;
}

export type ProjectDetail = {
  id: string;
  stage: Stage;
  isLive: boolean;
  dirty: boolean;
  slug: string | null;
  updatedAt: string;
  publishedAt: string | null;
  submittedById: string | null;
  approvedById: string | null;
  builder: { id: string; name: string; active: boolean };
  draft: DraftInput;
  validation: DraftValidation;
  actions: ActionMap;
  currentVersion: number | null;
  publishedVersion: number | null;
};

function toDetail(actor: Actor, p: LoadedProject): ProjectDetail {
  const draft = normalizeDraft(p.draft);
  const validation = validateDraft(draft);
  const stage = stageOf(p);
  const dirty = isDirty(p);
  const reviewed = p.currentVersion && (stage === "IN_REVIEW" || stage === "APPROVED") ? validateDraft(normalizeDraft(p.currentVersion.snapshot)) : validation;
  return {
    id: p.id,
    stage,
    isLive: !!p.publishedVersionId,
    dirty,
    slug: p.slug,
    updatedAt: p.updatedAt.toISOString(),
    publishedAt: p.publishedAt?.toISOString() ?? null,
    submittedById: p.submittedById,
    approvedById: p.approvedById,
    builder: p.builder,
    draft,
    validation,
    actions: availableActions(actor, {
      stage,
      isLive: !!p.publishedVersionId,
      dirty,
      valid: validation.valid,
      blockers: reviewed.blockers,
      builderActive: p.builder.active,
      submittedById: p.submittedById,
    }),
    currentVersion: p.currentVersion?.number ?? null,
    publishedVersion: p.publishedVersion?.number ?? null,
  };
}

export async function getProject(actor: Actor | null, id: string): Promise<ProjectDetail> {
  authorize(actor, "project:read");
  const p = await db.project.findUnique({ where: { id }, include: projectInclude });
  if (!p || p.deletedAt) throw notFound("Project");
  return toDetail(actor, p);
}

export type ProjectListQuery = { q?: string; status?: Stage; builderId?: string; page?: number; pageSize?: number };

export async function listProjects(actor: Actor | null, query: ProjectListQuery = {}) {
  authorize(actor, "project:read");
  const pageSize = Math.min(Math.max(query.pageSize ?? 20, 1), PAGE_SIZE_MAX);
  const page = Math.max(query.page ?? 1, 1);
  const where: Prisma.ProjectWhereInput = {
    deletedAt: null,
    ...(query.status ? { status: query.status } : {}),
    ...(query.builderId ? { builderId: query.builderId } : {}),
    ...(query.q?.trim() ? { draft: { path: ["name"], string_contains: query.q.trim(), mode: "insensitive" } } : {}),
  };
  const [total, rows] = await Promise.all([
    db.project.count({ where }),
    db.project.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        status: true,
        slug: true,
        draft: true,
        updatedAt: true,
        publishedVersionId: true,
        currentVersion: { select: { id: true, status: true } },
        builder: { select: { id: true, name: true } },
      },
    }),
  ]);
  const items = rows.map((r) => {
    const d = r.draft as { name?: string; location?: { city?: string; locality?: string } } | null;
    const revision =
      r.publishedVersionId && r.currentVersion && r.currentVersion.id !== r.publishedVersionId ? (r.currentVersion.status as Stage) : null;
    return {
      id: r.id,
      name: d?.name ?? "Untitled",
      city: d?.location?.city ?? "",
      locality: d?.location?.locality ?? "",
      status: r.status as Stage,
      revision,
      isLive: !!r.publishedVersionId,
      slug: r.slug,
      builder: r.builder,
      updatedAt: r.updatedAt.toISOString(),
    };
  });
  return { items, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function stageCounts(actor: Actor | null) {
  authorize(actor, "project:read");
  const rows = await db.project.groupBy({ by: ["status"], where: { deletedAt: null }, _count: { _all: true } });
  const out: Record<string, number> = { DRAFT: 0, IN_REVIEW: 0, APPROVED: 0, PUBLISHED: 0, ARCHIVED: 0 };
  for (const r of rows) out[r.status] = r._count._all;
  return out;
}

export async function createProject(actor: Actor | null, input: { builderId: string; name: string }, ctx: Ctx = {}) {
  authorize(actor, "project:write");
  const name = draftInputSchema.shape.name.parse(input.name);
  return inTx(async (tx) => {
    const builder = await tx.builderProfile.findUnique({ where: { id: input.builderId }, select: { id: true, active: true } });
    if (!builder) throw new HttpError(422, "validation_error", "Builder not found", { builderId: "Select a valid builder" });
    if (!builder.active) throw new HttpError(422, "validation_error", "Builder is inactive", { builderId: "Builder is inactive" });
    const slug = await uniqueSlug(tx, name);
    const project = await tx.project.create({
      data: { builderId: builder.id, slug, draft: emptyDraft(builder.id, name, slug) as Prisma.InputJsonValue, createdById: actor.userId },
    });
    await audit({ actorId: actor.userId, action: "project.create", resource: "project", resourceId: project.id, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return { id: project.id, slug };
  });
}

export async function saveDraft(
  actor: Actor | null,
  id: string,
  input: { draft: unknown; expectedUpdatedAt: string },
  ctx: Ctx = {},
) {
  authorize(actor, "project:write");
  const parsed = draftInputSchema.parse(input.draft);
  const expected = new Date(input.expectedUpdatedAt);
  if (Number.isNaN(expected.getTime())) throw new HttpError(422, "validation_error", "Invalid expectedUpdatedAt");
  return inTx(async (tx) => {
    const p = await lockAndLoad(tx, id);
    const stage = stageOf(p);
    if (!(stage === "DRAFT" || stage === "APPROVED" || (stage === "PUBLISHED" && !!p.publishedVersionId))) {
      throw conflict(`Project cannot be edited while ${stage.replace("_", " ").toLowerCase()}`);
    }
    if (p.updatedAt.getTime() !== expected.getTime()) {
      throw conflict("This project was changed by someone else. Reload to see the latest version before saving.");
    }
    const next: DraftInput = { ...parsed, builderId: p.builderId };
    const keyIssues = assetKeyIssues(next);
    if (Object.keys(keyIssues).length) throw new HttpError(422, "validation_error", "Invalid file reference", keyIssues);
    if (next.slug && (await slugTaken(tx, next.slug, p.id))) {
      throw new HttpError(409, "conflict", "Slug is already in use", { slug: "This slug is already used by another project" });
    }
    const data: Prisma.ProjectUncheckedUpdateInput = { draft: next as Prisma.InputJsonValue };
    if (stage === "APPROVED") Object.assign(data, revisionStage(p, "DRAFT", null));
    const updated = await tx.project.update({ where: { id }, data });
    await audit(
      { actorId: actor.userId, action: "project.draft.save", resource: "project", resourceId: id, meta: stage === "APPROVED" ? { approvalVoided: true } : undefined, requestId: ctx.requestId, ip: ctx.ip },
      tx,
    );
    return { updatedAt: updated.updatedAt.toISOString() };
  });
}

export async function submitForReview(actor: Actor | null, id: string, note: string | null, ctx: Ctx = {}) {
  authorize(actor, "project:write");
  return inTx(async (tx) => {
    const p = await lockAndLoad(tx, id);
    const stage = stageOf(p);
    if (!(stage === "DRAFT" || (stage === "PUBLISHED" && isDirty(p)))) throw conflict("Only drafts with changes can be submitted");
    const draft = normalizeDraft(p.draft);
    const validation = validateDraft(draft);
    if (!validation.valid) throw new HttpError(422, "validation_error", "Resolve validation issues before submitting", fieldsFrom(validation));
    const snapshot = parseStrict(draft);
    const version = await addVersion(tx, id, "IN_REVIEW", snapshot, actor.userId, note);
    await tx.project.update({
      where: { id },
      data: { submittedById: actor.userId, approvedById: null, ...revisionStage(p, "IN_REVIEW", version.id) },
    });
    await emit(tx, "ProjectSubmitted", id, actor, ctx, { projectId: id, versionId: version.id, version: version.number });
    await audit({ actorId: actor.userId, action: "project.submit", resource: "project", resourceId: id, meta: { version: version.number }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return { version: version.number };
  });
}

export async function requestChanges(actor: Actor | null, id: string, note: string, ctx: Ctx = {}) {
  authorize(actor, "project:review");
  const reason = note.trim();
  if (!reason) throw new HttpError(422, "validation_error", "A note is required", { note: "Explain what needs to change" });
  return inTx(async (tx) => {
    const p = await lockAndLoad(tx, id);
    const stage = stageOf(p);
    if (stage !== "IN_REVIEW" && stage !== "APPROVED") throw conflict("Nothing awaiting review");
    await tx.project.update({ where: { id }, data: { approvedById: null, ...revisionStage(p, "DRAFT", null) } });
    await emit(tx, "ProjectChangesRequested", id, actor, ctx, { projectId: id, note: reason });
    await audit({ actorId: actor.userId, action: "project.request_changes", resource: "project", resourceId: id, meta: { note: reason }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
}

export async function approveProject(actor: Actor | null, id: string, note: string | null, ctx: Ctx = {}) {
  authorize(actor, "project:review");
  return inTx(async (tx) => {
    const p = await lockAndLoad(tx, id);
    if (stageOf(p) !== "IN_REVIEW" || !p.currentVersion) throw conflict("Project is not awaiting review");
    assertNotSelfApproval(actor, p.submittedById);
    const version = await addVersion(tx, id, "APPROVED", p.currentVersion.snapshot, actor.userId, note);
    await tx.project.update({ where: { id }, data: { approvedById: actor.userId, ...revisionStage(p, "APPROVED", version.id) } });
    await emit(tx, "ProjectApproved", id, actor, ctx, { projectId: id, versionId: version.id, version: version.number });
    await audit({ actorId: actor.userId, action: "project.approve", resource: "project", resourceId: id, meta: { version: version.number }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return { version: version.number };
  });
}

export type PublishResult = { slug: string; previousSlug: string | null; version: number };

export async function publishProject(actor: Actor | null, id: string, ctx: Ctx = {}): Promise<PublishResult> {
  authorize(actor, "project:publish");
  return inTx(async (tx) => {
    const p = await lockAndLoad(tx, id);
    if (stageOf(p) !== "APPROVED" || !p.currentVersion) throw conflict("Project must be approved before publishing");
    assertNotSelfApproval(actor, p.submittedById);
    if (!p.builder.active) throw new HttpError(422, "publish_blocked", "Builder is inactive");

    const snapshot: ProjectDraft = parseStrict(p.currentVersion.snapshot);
    const validation = validateDraft(normalizeDraft(snapshot));
    if (validation.blockers.length > 0) {
      throw new HttpError(422, "publish_blocked", `Publish blocked: ${validation.blockers.join("; ")}`, Object.fromEntries(validation.blockers.map((b, i) => [`blocker.${i}`, b])));
    }

    const desired = snapshot.slug ?? p.slug ?? (await uniqueSlug(tx, snapshot.name, id));
    if (desired !== p.slug && (await slugTaken(tx, desired, id))) {
      throw new HttpError(409, "conflict", "Slug is already in use", { slug: "This slug is already used by another project" });
    }
    const previousSlug = p.slug && p.slug !== desired ? p.slug : null;
    if (previousSlug && p.publishedAt) {
      await tx.slugRedirect.upsert({ where: { oldSlug: previousSlug }, create: { oldSlug: previousSlug, projectId: id }, update: { projectId: id } });
    }
    await tx.slugRedirect.deleteMany({ where: { oldSlug: desired, projectId: id } });

    const published = { ...snapshot, slug: desired };
    const version = await addVersion(tx, id, "PUBLISHED", published, actor.userId);
    const now = new Date();
    await tx.project.update({
      where: { id },
      data: {
        status: "PUBLISHED",
        slug: desired,
        draft: { ...normalizeDraft(p.draft), slug: desired } as Prisma.InputJsonValue,
        publishedVersionId: version.id,
        currentVersionId: version.id,
        publishedAt: now,
      },
    });
    await syncProjection(tx, id, published, now);
    await emit(tx, "ProjectPublished", id, actor, ctx, { projectId: id, slug: desired, previousSlug, versionId: version.id, version: version.number });
    await audit({ actorId: actor.userId, action: "project.publish", resource: "project", resourceId: id, meta: { version: version.number, slug: desired, previousSlug }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return { slug: desired, previousSlug, version: version.number };
  });
}

export async function archiveProject(actor: Actor | null, id: string, reason: string | null, ctx: Ctx = {}) {
  authorize(actor, "project:archive");
  return inTx(async (tx) => {
    const p = await lockAndLoad(tx, id);
    if (p.status === "ARCHIVED") throw conflict("Project is already archived");
    const snapshot = p.publishedVersion?.snapshot ?? p.draft;
    const version = await addVersion(tx, id, "ARCHIVED", snapshot, actor.userId, reason);
    await tx.project.update({ where: { id }, data: { status: "ARCHIVED", publishedVersionId: null, currentVersionId: version.id } });
    await emit(tx, "ProjectArchived", id, actor, ctx, { projectId: id, slug: p.slug, wasLive: !!p.publishedVersionId });
    await audit({ actorId: actor.userId, action: "project.archive", resource: "project", resourceId: id, meta: { reason, wasLive: !!p.publishedVersionId }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return { slug: p.slug, wasLive: !!p.publishedVersionId };
  });
}

export async function restoreProject(actor: Actor | null, id: string, ctx: Ctx = {}) {
  authorize(actor, "project:archive");
  return inTx(async (tx) => {
    const p = await lockAndLoad(tx, id);
    if (p.status !== "ARCHIVED") throw conflict("Project is not archived");
    await tx.project.update({ where: { id }, data: { status: "DRAFT", submittedById: null, approvedById: null } });
    await emit(tx, "ProjectRestored", id, actor, ctx, { projectId: id });
    await audit({ actorId: actor.userId, action: "project.restore", resource: "project", resourceId: id, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
}

export async function listVersions(actor: Actor | null, id: string) {
  authorize(actor, "project:read");
  const p = await db.project.findUnique({ where: { id }, select: { id: true, deletedAt: true, publishedVersionId: true, currentVersionId: true } });
  if (!p || p.deletedAt) throw notFound("Project");
  const rows = await db.projectVersion.findMany({
    where: { projectId: id },
    orderBy: { number: "desc" },
    select: { id: true, number: true, status: true, note: true, createdById: true, createdAt: true },
  });
  const users = await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdById))] } }, select: { id: true, name: true } });
  const names = new Map(users.map((u) => [u.id, u.name]));
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    status: r.status as Stage,
    note: r.note,
    createdAt: r.createdAt.toISOString(),
    createdBy: names.get(r.createdById) ?? "Unknown",
    isPublished: r.id === p.publishedVersionId,
  }));
}

export async function getVersionSnapshot(actor: Actor | null, id: string, number: number) {
  authorize(actor, "project:read");
  const v = await db.projectVersion.findUnique({ where: { projectId_number: { projectId: id, number } } });
  if (!v) throw notFound("Version");
  return { number: v.number, status: v.status as Stage, snapshot: normalizeDraft(v.snapshot) };
}

export async function auditTrail(actor: Actor | null, id: string, limit = 30) {
  authorize(actor, "project:read");
  const rows = await db.auditLog.findMany({ where: { resource: "project", resourceId: id }, orderBy: { createdAt: "desc" }, take: limit });
  const users = await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.actorId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } });
  const names = new Map(users.map((u) => [u.id, u.name]));
  return rows.map((r) => ({ id: r.id, action: r.action, at: r.createdAt.toISOString(), actor: r.actorId ? (names.get(r.actorId) ?? "Unknown") : "System" }));
}

/** Mirrors the published snapshot into the relational projection used by search and inventory. */
async function syncProjection(tx: Tx, projectId: string, s: ProjectDraft, now: Date) {
  const loc = s.location;
  const locData = {
    city: loc.city,
    locality: loc.locality,
    state: loc.state,
    pincode: loc.pincode,
    addressLine: loc.addressLine,
    latitude: loc.coordsVerified ? loc.latitude : null,
    longitude: loc.coordsVerified ? loc.longitude : null,
    coordsVerified: loc.coordsVerified,
    landmarks: loc.landmarks as Prisma.InputJsonValue,
  };
  await tx.projectLocation.upsert({ where: { projectId }, create: { projectId, ...locData }, update: locData });

  const existing = await tx.propertyConfiguration.findMany({ where: { projectId }, include: { _count: { select: { units: true } } } });
  const keep = new Set<string>();
  for (const c of s.configurations) {
    const data = {
      bedrooms: c.bedrooms,
      carpetAreaSqft: c.carpetAreaSqft,
      priceMinPaise: c.priceMinPaise === null ? null : BigInt(c.priceMinPaise),
      priceMaxPaise: c.priceMaxPaise === null ? null : BigInt(c.priceMaxPaise),
      priceUpdatedAt: now,
    };
    const match = existing.find((e) => e.label === c.label && e.type === c.type && !keep.has(e.id));
    if (match) {
      keep.add(match.id);
      await tx.propertyConfiguration.update({ where: { id: match.id }, data });
    } else {
      const created = await tx.propertyConfiguration.create({ data: { projectId, type: c.type, label: c.label, ...data } });
      keep.add(created.id);
    }
  }
  const stale = existing.filter((e) => !keep.has(e.id) && e._count.units === 0).map((e) => e.id);
  if (stale.length) await tx.propertyConfiguration.deleteMany({ where: { id: { in: stale } } });

  await tx.projectAmenity.deleteMany({ where: { projectId } });
  for (const name of new Set(s.amenities.map((a) => a.trim()).filter(Boolean))) {
    const amenity = await tx.amenity.upsert({ where: { name }, create: { name }, update: {} });
    await tx.projectAmenity.create({ data: { projectId, amenityId: amenity.id } });
  }

  await tx.projectMedia.deleteMany({ where: { projectId } });
  if (s.media.length) {
    await tx.projectMedia.createMany({
      data: s.media.map((m, i) => ({ projectId, kind: m.kind, storageKey: m.storageKey, alt: m.alt, isHero: m.isHero, sortOrder: i })),
    });
  }
  await tx.projectDocument.deleteMany({ where: { projectId } });
  if (s.documents.length) {
    await tx.projectDocument.createMany({
      data: s.documents.map((d) => ({ projectId, title: d.title, storageKey: d.storageKey, mimeType: d.mimeType, visibility: d.visibility })),
    });
  }
}
