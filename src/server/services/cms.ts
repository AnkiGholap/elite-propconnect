import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma, type ContentStatus } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { assertNotSelfApproval, authorize, can, ForbiddenError, type Actor } from "@/server/permissions";
import { HttpError, conflict, notFound } from "@/server/security/api";
import { checklistBlocks, runChecklist, type ChecklistItem, type Peer } from "@/features/cms/checklist";
import {
  CONTENT_SCHEMA,
  PUBLIC_PREFIX,
  emptySiteContent,
  faqInputSchema,
  siteContentSchema,
  type CmsContent,
  type CmsKind,
  type LocalityContent,
  type PageContent,
  type PostContent,
  type SiteContent,
} from "@/features/cms/schema";
import { analyseRules, hasBlockingIssues, type RedirectRule } from "@/features/seo/redirects";
import { readSeo, type SeoFields } from "@/features/seo/schema";
import type { Ctx } from "./projects";

type Tx = Prisma.TransactionClient;
type Json = Prisma.InputJsonValue;
const asJson = (v: unknown) => v as Json;

const MAX_REVISIONS = 30;
const MAX_PUBLISHED_REVISIONS = 15;
const REDIRECTS_KEY = "seo.redirects";

export type WorkingState = "DRAFT" | "IN_REVIEW" | "PUBLISHED" | "ARCHIVED";
export type Revision = { n: number; at: string; by: string | null; action: "create" | "edit" | "submit" | "publish" | "rollback" | "unpublish"; published: boolean; content: CmsContent };
type Pending = { content: CmsContent; state: "DRAFT" | "IN_REVIEW"; at: string; by: string };
type EntityState = { lastEditorId: string | null; lastPublishedSlug: string | null; pending: Pending | null; revisions: Revision[]; counter: number };

const stateKey = (kind: CmsKind, id: string) => `cms.state.${kind}.${id}`;
const localityKey = (id: string) => `cms.locality.${id}`;

async function lock(tx: Tx, key: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`setting:${key}`}))`;
}

async function readState(tx: Tx, kind: CmsKind, id: string): Promise<EntityState> {
  const row = await tx.appSetting.findUnique({ where: { key: stateKey(kind, id) } });
  const v = (row?.value ?? {}) as Partial<EntityState>;
  return {
    lastEditorId: v.lastEditorId ?? null,
    lastPublishedSlug: v.lastPublishedSlug ?? null,
    pending: v.pending ?? null,
    revisions: Array.isArray(v.revisions) ? v.revisions : [],
    counter: v.counter ?? 0,
  };
}

async function writeState(tx: Tx, kind: CmsKind, id: string, state: EntityState) {
  const key = stateKey(kind, id);
  await tx.appSetting.upsert({ where: { key }, create: { key, value: asJson(state) }, update: { value: asJson(state) } });
}

function pushRevision(state: EntityState, actorId: string | null, action: Revision["action"], content: CmsContent, published: boolean) {
  state.counter += 1;
  state.revisions.push({ n: state.counter, at: new Date().toISOString(), by: actorId, action, published, content });
  if (state.revisions.length > MAX_REVISIONS) {
    const keepPublished = state.revisions.filter((r) => r.published).slice(-MAX_PUBLISHED_REVISIONS);
    const keepSet = new Set(keepPublished.map((r) => r.n));
    const others = state.revisions.filter((r) => !keepSet.has(r.n)).slice(-(MAX_REVISIONS - keepPublished.length));
    const all = new Set([...keepSet, ...others.map((r) => r.n)]);
    state.revisions = state.revisions.filter((r) => all.has(r.n));
  }
}

// ───────────────────────── Row adapters ─────────────────────────

type Live = { id: string; status: ContentStatus; slug: string; publishedAt: Date | null; updatedAt: Date; content: CmsContent; seo: SeoFields };

type LocalityExtras = Partial<Pick<LocalityContent, "gettingAround" | "livingHere" | "amenitiesAndSchools" | "investmentNotes" | "bestFor" | "sourcesNote" | "heroImageKey" | "heroAlt">> & { seo?: unknown };

async function readLocalityExtras(tx: Tx | typeof db, id: string): Promise<LocalityExtras> {
  const row = await tx.appSetting.findUnique({ where: { key: localityKey(id) } });
  return row?.value && typeof row.value === "object" && !Array.isArray(row.value) ? (row.value as LocalityExtras) : {};
}

function toLocalityContent(row: { city: string; name: string; slug: string; description: string | null; latitude: Prisma.Decimal | null; longitude: Prisma.Decimal | null }, x: LocalityExtras): LocalityContent {
  return CONTENT_SCHEMA.locality.parse({
    city: row.city,
    name: row.name,
    slug: row.slug,
    summary: row.description ?? "",
    gettingAround: x.gettingAround ?? "",
    livingHere: x.livingHere ?? "",
    amenitiesAndSchools: x.amenitiesAndSchools ?? "",
    investmentNotes: x.investmentNotes ?? "",
    bestFor: x.bestFor ?? [],
    sourcesNote: x.sourcesNote ?? "",
    heroImageKey: x.heroImageKey ?? null,
    heroAlt: x.heroAlt ?? "",
    latitude: row.latitude === null ? null : Number(row.latitude),
    longitude: row.longitude === null ? null : Number(row.longitude),
  });
}

async function loadLive(tx: Tx | typeof db, kind: CmsKind, id: string): Promise<Live | null> {
  if (kind === "post") {
    const r = await tx.post.findUnique({ where: { id } });
    if (!r) return null;
    const content = CONTENT_SCHEMA.post.safeParse({ title: r.title, slug: r.slug, excerpt: r.excerpt ?? "", body: r.body });
    return { id, status: r.status, slug: r.slug, publishedAt: r.publishedAt, updatedAt: r.updatedAt, content: content.success ? content.data : { title: r.title, slug: r.slug, excerpt: "", body: r.body }, seo: readSeo(r.seo) };
  }
  if (kind === "page") {
    const r = await tx.cmsPage.findUnique({ where: { id } });
    if (!r) return null;
    const sections = (r.body as { sections?: unknown } | null)?.sections ?? [];
    const parsed = CONTENT_SCHEMA.page.safeParse({ title: r.title, slug: r.slug, sections });
    return { id, status: r.status, slug: r.slug, publishedAt: r.publishedAt, updatedAt: r.updatedAt, content: parsed.success ? parsed.data : { title: r.title, slug: r.slug, sections: [] }, seo: readSeo(r.seo) };
  }
  const r = await tx.locality.findUnique({ where: { id } });
  if (!r) return null;
  const extras = await readLocalityExtras(tx, id);
  const rowUpdated = new Date(0);
  return { id, status: r.status, slug: r.slug, publishedAt: null, updatedAt: rowUpdated, content: toLocalityContent(r, extras), seo: readSeo(extras.seo) };
}

function mapUnique(e: unknown): never {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw conflict("That slug (or city and name) is already used by another item");
  throw e;
}

async function insertRow(tx: Tx, kind: CmsKind, content: CmsContent, actorId: string): Promise<string> {
  if (kind === "post") {
    const c = content as PostContent;
    return (await tx.post.create({ data: { title: c.title, slug: c.slug, excerpt: c.excerpt || null, body: c.body, status: "DRAFT", authorId: actorId }, select: { id: true } })).id;
  }
  if (kind === "page") {
    const c = content as PageContent;
    return (await tx.cmsPage.create({ data: { title: c.title, slug: c.slug, status: "DRAFT", body: asJson({ sections: c.sections }) }, select: { id: true } })).id;
  }
  const c = content as LocalityContent;
  const row = await tx.locality.create({ data: { city: c.city, name: c.name, slug: c.slug, description: c.summary || null, status: "DRAFT", latitude: c.latitude, longitude: c.longitude }, select: { id: true } });
  await writeLocalityExtras(tx, row.id, c);
  return row.id;
}

async function writeLocalityExtras(tx: Tx, id: string, c: LocalityContent) {
  const key = localityKey(id);
  await lock(tx, key);
  const current = await readLocalityExtras(tx, id);
  const value = {
    ...current,
    gettingAround: c.gettingAround,
    livingHere: c.livingHere,
    amenitiesAndSchools: c.amenitiesAndSchools,
    investmentNotes: c.investmentNotes,
    bestFor: c.bestFor,
    sourcesNote: c.sourcesNote,
    heroImageKey: c.heroImageKey,
    heroAlt: c.heroAlt,
  };
  await tx.appSetting.upsert({ where: { key }, create: { key, value: asJson(value) }, update: { value: asJson(value) } });
}

async function writeRow(tx: Tx, kind: CmsKind, id: string, content: CmsContent, extra: { status?: ContentStatus; publishedAt?: Date | null } = {}) {
  const meta = { ...(extra.status ? { status: extra.status } : {}), ...(extra.publishedAt !== undefined ? { publishedAt: extra.publishedAt } : {}) };
  if (kind === "post") {
    const c = content as PostContent;
    await tx.post.update({ where: { id }, data: { title: c.title, slug: c.slug, excerpt: c.excerpt || null, body: c.body, ...meta } });
  } else if (kind === "page") {
    const c = content as PageContent;
    await tx.cmsPage.update({ where: { id }, data: { title: c.title, slug: c.slug, body: asJson({ sections: c.sections }), ...meta } });
  } else {
    const c = content as LocalityContent;
    await tx.locality.update({ where: { id }, data: { city: c.city, name: c.name, slug: c.slug, description: c.summary || null, latitude: c.latitude, longitude: c.longitude, ...(extra.status ? { status: extra.status } : {}) } });
    await writeLocalityExtras(tx, id, c);
  }
}

const titleOf = (kind: CmsKind, c: CmsContent) => (kind === "locality" ? `${(c as LocalityContent).name}, ${(c as LocalityContent).city}` : (c as PostContent | PageContent).title);

async function loadPeers(tx: Tx | typeof db, kind: CmsKind, excludeId: string): Promise<Peer[]> {
  if (kind === "post") {
    const rows = await tx.post.findMany({ where: { id: { not: excludeId }, status: { not: "ARCHIVED" } }, select: { id: true, title: true, body: true, seo: true }, take: 1000 });
    return rows.map((r) => ({ id: r.id, title: r.title, summary: r.body, seoTitle: readSeo(r.seo).title, seoDescription: readSeo(r.seo).description }));
  }
  if (kind === "page") {
    const rows = await tx.cmsPage.findMany({ where: { id: { not: excludeId }, status: { not: "ARCHIVED" } }, select: { id: true, title: true, seo: true }, take: 1000 });
    return rows.map((r) => ({ id: r.id, title: r.title, summary: "", seoTitle: readSeo(r.seo).title, seoDescription: readSeo(r.seo).description }));
  }
  const rows = await tx.locality.findMany({ where: { id: { not: excludeId }, status: { not: "ARCHIVED" } }, take: 1000 });
  const extras = await tx.appSetting.findMany({ where: { key: { in: rows.map((r) => localityKey(r.id)) } } });
  const byKey = new Map(extras.map((e) => [e.key, (e.value ?? {}) as LocalityExtras]));
  return rows.map((r) => {
    const x = byKey.get(localityKey(r.id)) ?? {};
    const seo = readSeo(x.seo);
    const copy = [r.description ?? "", x.gettingAround ?? "", x.livingHere ?? "", x.amenitiesAndSchools ?? "", x.investmentNotes ?? ""].join(" ");
    return { id: r.id, title: `${r.name}, ${r.city}`, summary: copy, seoTitle: seo.title, seoDescription: seo.description };
  });
}

// ───────────────────────── Queries ─────────────────────────

export type EntityListItem = { id: string; kind: CmsKind; title: string; slug: string; status: ContentStatus; hasPending: boolean; updatedAt: string; path: string };
export type EntityListQuery = { q?: string; status?: ContentStatus; page?: number; pageSize?: number };

export async function listEntities(actor: Actor | null, kind: CmsKind, query: EntityListQuery = {}) {
  authorize(actor, "cms:write");
  const pageSize = Math.min(Math.max(query.pageSize ?? 20, 1), 50);
  const page = Math.max(query.page ?? 1, 1);
  const q = query.q?.trim();
  const statusWhere = query.status ? { status: query.status } : {};
  let rows: { id: string; title: string; slug: string; status: ContentStatus; updatedAt: Date }[];
  let total: number;
  if (kind === "post") {
    const where: Prisma.PostWhereInput = { ...statusWhere, ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { slug: { contains: q, mode: "insensitive" } }] } : {}) };
    [total, rows] = await Promise.all([db.post.count({ where }), db.post.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: (page - 1) * pageSize, take: pageSize, select: { id: true, title: true, slug: true, status: true, updatedAt: true } })]);
  } else if (kind === "page") {
    const where: Prisma.CmsPageWhereInput = { ...statusWhere, ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { slug: { contains: q, mode: "insensitive" } }] } : {}) };
    [total, rows] = await Promise.all([db.cmsPage.count({ where }), db.cmsPage.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: (page - 1) * pageSize, take: pageSize, select: { id: true, title: true, slug: true, status: true, updatedAt: true } })]);
  } else {
    const where: Prisma.LocalityWhereInput = { ...statusWhere, ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { city: { contains: q, mode: "insensitive" } }, { slug: { contains: q, mode: "insensitive" } }] } : {}) };
    const [count, found] = await Promise.all([db.locality.count({ where }), db.locality.findMany({ where, orderBy: [{ city: "asc" }, { name: "asc" }], skip: (page - 1) * pageSize, take: pageSize })]);
    total = count;
    rows = found.map((r) => ({ id: r.id, title: `${r.name}, ${r.city}`, slug: r.slug, status: r.status, updatedAt: new Date(0) }));
  }
  const states = await db.appSetting.findMany({ where: { key: { in: rows.map((r) => stateKey(kind, r.id)) } }, select: { key: true, value: true, updatedAt: true } });
  const stateByKey = new Map(states.map((s) => [s.key, s]));
  return {
    items: rows.map<EntityListItem>((r) => {
      const st = stateByKey.get(stateKey(kind, r.id));
      const pending = !!(st?.value as Partial<EntityState> | undefined)?.pending;
      const updated = st && st.updatedAt > r.updatedAt ? st.updatedAt : r.updatedAt;
      return { id: r.id, kind, title: r.title, slug: r.slug, status: r.status, hasPending: pending, updatedAt: updated.toISOString(), path: `${PUBLIC_PREFIX[kind]}${r.slug}` };
    }),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export type EntityDetail = {
  id: string;
  kind: CmsKind;
  status: ContentStatus;
  workingState: WorkingState;
  hasPending: boolean;
  live: CmsContent;
  working: CmsContent;
  seo: SeoFields;
  lastEditorId: string | null;
  checklist: ChecklistItem[];
  revisions: { n: number; at: string; by: string | null; action: Revision["action"]; published: boolean }[];
  can: { write: boolean; publish: boolean; publishBlockedBySelf: boolean };
  publicPath: string;
  publishedAt: string | null;
};

export async function getEntity(actor: Actor | null, kind: CmsKind, id: string): Promise<EntityDetail> {
  authorize(actor, "cms:write");
  const live = await loadLive(db, kind, id);
  if (!live) throw notFound(kind === "post" ? "Post" : kind === "page" ? "Page" : "Locality");
  const state = await readState(db, kind, id);
  const working = state.pending?.content ?? live.content;
  const workingState: WorkingState = state.pending ? state.pending.state : live.status;
  const peers = await loadPeers(db, kind, id);
  return {
    id,
    kind,
    status: live.status,
    workingState,
    hasPending: !!state.pending,
    live: live.content,
    working,
    seo: live.seo,
    lastEditorId: state.lastEditorId,
    checklist: runChecklist(kind, working, peers, { title: live.seo.title, description: live.seo.description }),
    revisions: state.revisions.map(({ n, at, by, action, published }) => ({ n, at, by, action, published })).reverse(),
    can: { write: true, publish: can(actor, "cms:publish"), publishBlockedBySelf: state.lastEditorId === actor.userId },
    publicPath: `${PUBLIC_PREFIX[kind]}${live.slug}`,
    publishedAt: live.publishedAt?.toISOString() ?? null,
  };
}

// ───────────────────────── Mutations ─────────────────────────

const label = (kind: CmsKind) => (kind === "post" ? "Post" : kind === "page" ? "Page" : "Locality");

export async function createEntity(actor: Actor | null, kind: CmsKind, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "cms:write");
  const content = CONTENT_SCHEMA[kind].parse(raw) as CmsContent;
  try {
    return await db.$transaction(async (tx) => {
      const id = await insertRow(tx, kind, content, actor.userId);
      const state = await readState(tx, kind, id);
      state.lastEditorId = actor.userId;
      pushRevision(state, actor.userId, "create", content, false);
      await writeState(tx, kind, id, state);
      await audit({ actorId: actor.userId, action: `cms.${kind}.create`, resource: `cms:${kind}`, resourceId: id, meta: { slug: (content as { slug: string }).slug }, requestId: ctx.requestId, ip: ctx.ip }, tx);
      return { id };
    });
  } catch (e) {
    return mapUnique(e);
  }
}

/** Edits a non-live item in place; edits to a live item are held as a pending draft until published. */
export async function saveEntity(actor: Actor | null, kind: CmsKind, id: string, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "cms:write");
  const content = CONTENT_SCHEMA[kind].parse(raw) as CmsContent;
  try {
    await db.$transaction(async (tx) => {
      await lock(tx, stateKey(kind, id));
      const live = await loadLive(tx, kind, id);
      if (!live) throw notFound(label(kind));
      const state = await readState(tx, kind, id);
      if (live.status === "PUBLISHED") {
        const slugTaken = await slugInUse(tx, kind, (content as { slug: string }).slug, id);
        if (slugTaken) throw conflict("That slug is already used by another item");
        state.pending = { content, state: "DRAFT", at: new Date().toISOString(), by: actor.userId };
      } else {
        await writeRow(tx, kind, id, content, { status: "DRAFT" });
        state.pending = null;
      }
      state.lastEditorId = actor.userId;
      pushRevision(state, actor.userId, "edit", content, false);
      await writeState(tx, kind, id, state);
      await audit({ actorId: actor.userId, action: `cms.${kind}.save`, resource: `cms:${kind}`, resourceId: id, meta: { live: live.status === "PUBLISHED" }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    });
  } catch (e) {
    mapUnique(e);
  }
  return { ok: true };
}

async function slugInUse(tx: Tx, kind: CmsKind, slug: string, exceptId: string) {
  const where = { slug, id: { not: exceptId } };
  if (kind === "post") return !!(await tx.post.findFirst({ where, select: { id: true } }));
  if (kind === "page") return !!(await tx.cmsPage.findFirst({ where, select: { id: true } }));
  return !!(await tx.locality.findFirst({ where, select: { id: true } }));
}

export async function submitForReview(actor: Actor | null, kind: CmsKind, id: string, ctx: Ctx = {}) {
  authorize(actor, "cms:write");
  await db.$transaction(async (tx) => {
    await lock(tx, stateKey(kind, id));
    const live = await loadLive(tx, kind, id);
    if (!live) throw notFound(label(kind));
    const state = await readState(tx, kind, id);
    if (state.pending) {
      if (state.pending.state === "IN_REVIEW") throw conflict("Already in review");
      state.pending.state = "IN_REVIEW";
    } else if (live.status === "DRAFT" || live.status === "ARCHIVED") {
      await writeRow(tx, kind, id, live.content, { status: "IN_REVIEW" });
    } else {
      throw conflict(live.status === "PUBLISHED" ? "Make an edit before submitting for review" : "Already in review");
    }
    pushRevision(state, actor.userId, "submit", state.pending?.content ?? live.content, false);
    await writeState(tx, kind, id, state);
    await audit({ actorId: actor.userId, action: `cms.${kind}.submit`, resource: `cms:${kind}`, resourceId: id, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return { ok: true };
}

/** Reviewer sends an in-review item back to the author. */
export async function returnToDraft(actor: Actor | null, kind: CmsKind, id: string, note: string | undefined, ctx: Ctx = {}) {
  authorize(actor, "cms:publish");
  await db.$transaction(async (tx) => {
    await lock(tx, stateKey(kind, id));
    const live = await loadLive(tx, kind, id);
    if (!live) throw notFound(label(kind));
    const state = await readState(tx, kind, id);
    if (state.pending?.state === "IN_REVIEW") state.pending.state = "DRAFT";
    else if (!state.pending && live.status === "IN_REVIEW") await writeRow(tx, kind, id, live.content, { status: "DRAFT" });
    else throw conflict("Nothing is awaiting review");
    await writeState(tx, kind, id, state);
    await audit({ actorId: actor.userId, action: `cms.${kind}.return`, resource: `cms:${kind}`, resourceId: id, meta: { note: note?.slice(0, 500) ?? null }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return { ok: true };
}

async function redirectOnSlugChange(tx: Tx, kind: CmsKind, oldSlug: string | null, newSlug: string, actorId: string) {
  if (!oldSlug || oldSlug === newSlug) return;
  const from = `${PUBLIC_PREFIX[kind]}${oldSlug}`;
  const to = `${PUBLIC_PREFIX[kind]}${newSlug}`;
  await lock(tx, REDIRECTS_KEY);
  const row = await tx.appSetting.findUnique({ where: { key: REDIRECTS_KEY } });
  const existing = (Array.isArray(row?.value) ? (row!.value as unknown as RedirectRule[]) : []).filter((r) => r && r.from !== to);
  const rule: RedirectRule = { id: randomUUID(), from, to, status: 301, enabled: true, note: "Slug changed in CMS" };
  const next = [...existing.filter((r) => r.from !== from), rule];
  if (hasBlockingIssues(analyseRules(next).filter((i) => i.ruleIds.includes(rule.id)))) {
    await audit({ actorId, action: "cms.redirect.skipped", resource: `cms:${kind}`, meta: { from, to } }, tx);
    return;
  }
  await tx.appSetting.upsert({ where: { key: REDIRECTS_KEY }, create: { key: REDIRECTS_KEY, value: asJson(next) }, update: { value: asJson(next) } });
  await audit({ actorId, action: "cms.redirect.create", resource: `cms:${kind}`, meta: { from, to } }, tx);
}

export class ChecklistError extends HttpError {
  constructor(public items: ChecklistItem[]) {
    const failing = items.filter((i) => i.status === "fail");
    super(422, "checklist_failed", `Publishing is blocked: ${failing.map((i) => i.label).join("; ")}`, Object.fromEntries(failing.map((i) => [i.id, i.detail])));
  }
}

export async function publishEntity(actor: Actor | null, kind: CmsKind, id: string, ctx: Ctx = {}) {
  authorize(actor, "cms:publish");
  try {
    await db.$transaction(async (tx) => {
      await lock(tx, stateKey(kind, id));
      const live = await loadLive(tx, kind, id);
      if (!live) throw notFound(label(kind));
      const state = await readState(tx, kind, id);
      const workingState = state.pending ? state.pending.state : live.status;
      if (workingState !== "IN_REVIEW") throw conflict("Submit the item for review before publishing");
      assertNotSelfApproval(actor, state.lastEditorId);
      const content = (state.pending?.content ?? live.content) as CmsContent;
      const parsed = CONTENT_SCHEMA[kind].parse(content) as CmsContent;
      const peers = await loadPeers(tx, kind, id);
      const checklist = runChecklist(kind, parsed, peers, { title: live.seo.title, description: live.seo.description });
      if (checklistBlocks(checklist)) throw new ChecklistError(checklist);
      const newSlug = (parsed as { slug: string }).slug;
      const oldSlug = live.status === "PUBLISHED" ? live.slug : state.lastPublishedSlug;
      await writeRow(tx, kind, id, parsed, { status: "PUBLISHED", publishedAt: live.publishedAt ?? new Date() });
      await redirectOnSlugChange(tx, kind, oldSlug, newSlug, actor.userId);
      state.pending = null;
      state.lastPublishedSlug = newSlug;
      pushRevision(state, actor.userId, "publish", parsed, true);
      await writeState(tx, kind, id, state);
      await audit({ actorId: actor.userId, action: `cms.${kind}.publish`, resource: `cms:${kind}`, resourceId: id, meta: { slug: newSlug, editor: state.lastEditorId }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    });
  } catch (e) {
    mapUnique(e);
  }
  return { ok: true };
}

export async function unpublishEntity(actor: Actor | null, kind: CmsKind, id: string, archive: boolean, ctx: Ctx = {}) {
  authorize(actor, "cms:publish");
  await db.$transaction(async (tx) => {
    await lock(tx, stateKey(kind, id));
    const live = await loadLive(tx, kind, id);
    if (!live) throw notFound(label(kind));
    if (!archive && live.status !== "PUBLISHED") throw conflict("Only live items can be unpublished");
    const state = await readState(tx, kind, id);
    if (live.status === "PUBLISHED") state.lastPublishedSlug = live.slug;
    await writeRow(tx, kind, id, live.content, { status: archive ? "ARCHIVED" : "DRAFT" });
    pushRevision(state, actor.userId, "unpublish", live.content, false);
    await writeState(tx, kind, id, state);
    await audit({ actorId: actor.userId, action: archive ? `cms.${kind}.archive` : `cms.${kind}.unpublish`, resource: `cms:${kind}`, resourceId: id, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return { ok: true };
}

/** Restores a previously published snapshot as the live version. Pending drafts are left untouched. */
export async function rollbackEntity(actor: Actor | null, kind: CmsKind, id: string, revision: number, ctx: Ctx = {}) {
  authorize(actor, "cms:publish");
  try {
    await db.$transaction(async (tx) => {
      await lock(tx, stateKey(kind, id));
      const live = await loadLive(tx, kind, id);
      if (!live) throw notFound(label(kind));
      if (live.status !== "PUBLISHED") throw conflict("Rollback applies to live items only");
      const state = await readState(tx, kind, id);
      const rev = state.revisions.find((r) => r.n === revision && r.published);
      if (!rev) throw notFound("Published revision");
      const content = CONTENT_SCHEMA[kind].parse(rev.content) as CmsContent;
      await redirectOnSlugChange(tx, kind, live.slug, (content as { slug: string }).slug, actor.userId);
      await writeRow(tx, kind, id, content, { status: "PUBLISHED" });
      state.lastPublishedSlug = (content as { slug: string }).slug;
      pushRevision(state, actor.userId, "rollback", content, true);
      await writeState(tx, kind, id, state);
      await audit({ actorId: actor.userId, action: `cms.${kind}.rollback`, resource: `cms:${kind}`, resourceId: id, meta: { toRevision: revision }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    });
  } catch (e) {
    mapUnique(e);
  }
  return { ok: true };
}

export async function discardPending(actor: Actor | null, kind: CmsKind, id: string, ctx: Ctx = {}) {
  authorize(actor, "cms:write");
  await db.$transaction(async (tx) => {
    await lock(tx, stateKey(kind, id));
    const state = await readState(tx, kind, id);
    if (!state.pending) throw conflict("There is no pending draft");
    state.pending = null;
    await writeState(tx, kind, id, state);
    await audit({ actorId: actor.userId, action: `cms.${kind}.discard`, resource: `cms:${kind}`, resourceId: id, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return { ok: true };
}

// ───────────────────────── FAQs ─────────────────────────

export async function listFaqs(actor: Actor | null) {
  authorize(actor, "cms:write");
  return db.faq.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }], take: 500 });
}

export async function createFaq(actor: Actor | null, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "cms:write");
  const input = faqInputSchema.parse(raw);
  if (input.published && !can(actor, "cms:publish")) throw new ForbiddenError("Publishing requires the publish permission");
  const max = await db.faq.aggregate({ _max: { sortOrder: true } });
  const row = await db.faq.create({ data: { ...input, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
  await audit({ actorId: actor.userId, action: "cms.faq.create", resource: "cms:faq", resourceId: row.id, meta: { published: row.published }, requestId: ctx.requestId, ip: ctx.ip });
  return row;
}

export async function updateFaq(actor: Actor | null, id: string, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "cms:write");
  const input = faqInputSchema.parse(raw);
  const existing = await db.faq.findUnique({ where: { id } });
  if (!existing) throw notFound("FAQ");
  if (input.published !== existing.published && !can(actor, "cms:publish")) throw new ForbiddenError("Publishing requires the publish permission");
  const row = await db.faq.update({ where: { id }, data: input });
  await audit({ actorId: actor.userId, action: "cms.faq.update", resource: "cms:faq", resourceId: id, meta: { published: row.published }, requestId: ctx.requestId, ip: ctx.ip });
  return row;
}

export async function deleteFaq(actor: Actor | null, id: string, ctx: Ctx = {}) {
  authorize(actor, "cms:publish");
  const existing = await db.faq.findUnique({ where: { id } });
  if (!existing) throw notFound("FAQ");
  await db.faq.delete({ where: { id } });
  await audit({ actorId: actor.userId, action: "cms.faq.delete", resource: "cms:faq", resourceId: id, meta: { question: existing.question.slice(0, 120) }, requestId: ctx.requestId, ip: ctx.ip });
  return { ok: true };
}

export async function reorderFaqs(actor: Actor | null, orderedIds: string[], ctx: Ctx = {}) {
  authorize(actor, "cms:write");
  if (new Set(orderedIds).size !== orderedIds.length) throw new HttpError(422, "validation_error", "Duplicate ids");
  await db.$transaction(async (tx) => {
    const found = await tx.faq.findMany({ where: { id: { in: orderedIds } }, select: { id: true } });
    if (found.length !== orderedIds.length) throw notFound("FAQ");
    for (let i = 0; i < orderedIds.length; i++) await tx.faq.update({ where: { id: orderedIds[i]! }, data: { sortOrder: i + 1 } });
    await audit({ actorId: actor.userId, action: "cms.faq.reorder", resource: "cms:faq", meta: { count: orderedIds.length }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return { ok: true };
}

// ───────────────────────── Site content (home, banners, nav, testimonials) ─────────────────────────

const SITE_KEY = "cms.site";
type SiteDoc = { draft: SiteContent | null; live: SiteContent | null; lastEditorId: string | null; history: { n: number; at: string; by: string | null; content: SiteContent }[]; counter: number };

async function readSite(tx: Tx | typeof db): Promise<SiteDoc> {
  const row = await tx.appSetting.findUnique({ where: { key: SITE_KEY } });
  const v = (row?.value ?? {}) as Partial<SiteDoc>;
  const parse = (x: unknown) => {
    const r = siteContentSchema.safeParse(x);
    return r.success ? r.data : null;
  };
  return {
    draft: v.draft ? parse(v.draft) : null,
    live: v.live ? parse(v.live) : null,
    lastEditorId: v.lastEditorId ?? null,
    history: Array.isArray(v.history) ? v.history : [],
    counter: v.counter ?? 0,
  };
}

async function writeSite(tx: Tx, doc: SiteDoc) {
  await tx.appSetting.upsert({ where: { key: SITE_KEY }, create: { key: SITE_KEY, value: asJson(doc) }, update: { value: asJson(doc) } });
}

export async function siteIssues(content: SiteContent, opts: { checkProjects?: boolean } = {}): Promise<Record<string, string>> {
  const issues: Record<string, string> = {};
  content.testimonials.forEach((t, i) => {
    if (t.published && (!t.consentRecorded || t.consentNote.trim().length < 3)) issues[`testimonials.${i}.published`] = "Record the author's consent (and where it is kept) before publishing a testimonial";
  });
  content.banners.forEach((b, i) => {
    if (b.startsAt && b.endsAt && Date.parse(b.endsAt) <= Date.parse(b.startsAt)) issues[`banners.${i}.endsAt`] = "End must be after start";
  });
  const ids = content.home.featuredProjectIds;
  if (new Set(ids).size !== ids.length) issues["home.featuredProjectIds"] = "Each project can be featured once";
  else if (opts.checkProjects && ids.length) {
    const ok = await db.project.findMany({ where: { id: { in: ids }, status: "PUBLISHED", deletedAt: null, publishedVersionId: { not: null } }, select: { id: true } });
    const missing = ids.filter((id) => !ok.some((o) => o.id === id));
    if (missing.length) issues["home.featuredProjectIds"] = `Not published projects: ${missing.join(", ")}`;
  }
  return issues;
}

const throwIssues = (issues: Record<string, string>) => {
  if (Object.keys(issues).length) throw new HttpError(422, "validation_error", "Invalid input", issues);
};

export async function getSiteAdmin(actor: Actor | null) {
  authorize(actor, "cms:write");
  const doc = await readSite(db);
  return {
    draft: doc.draft ?? doc.live ?? emptySiteContent(),
    live: doc.live,
    hasDraft: !!doc.draft,
    lastEditorId: doc.lastEditorId,
    history: doc.history.map(({ n, at, by }) => ({ n, at, by })).reverse(),
    can: { publish: can(actor, "cms:publish"), publishBlockedBySelf: doc.lastEditorId === actor.userId },
  };
}

export async function saveSiteDraft(actor: Actor | null, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "cms:write");
  const content = siteContentSchema.parse(raw);
  throwIssues(await siteIssues(content));
  await db.$transaction(async (tx) => {
    await lock(tx, SITE_KEY);
    const doc = await readSite(tx);
    doc.draft = content;
    doc.lastEditorId = actor.userId;
    await writeSite(tx, doc);
    await audit({ actorId: actor.userId, action: "cms.site.save", resource: "cms:site", requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return { ok: true };
}

export async function publishSite(actor: Actor | null, ctx: Ctx = {}) {
  authorize(actor, "cms:publish");
  await db.$transaction(async (tx) => {
    await lock(tx, SITE_KEY);
    const doc = await readSite(tx);
    if (!doc.draft) throw conflict("There is no draft to publish");
    assertNotSelfApproval(actor, doc.lastEditorId);
    throwIssues(await siteIssues(doc.draft, { checkProjects: true }));
    if (doc.live) {
      doc.counter += 1;
      doc.history.push({ n: doc.counter, at: new Date().toISOString(), by: actor.userId, content: doc.live });
      doc.history = doc.history.slice(-20);
    }
    doc.live = doc.draft;
    doc.draft = null;
    await writeSite(tx, doc);
    await audit({ actorId: actor.userId, action: "cms.site.publish", resource: "cms:site", meta: { editor: doc.lastEditorId }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return { ok: true };
}

export async function discardSiteDraft(actor: Actor | null, ctx: Ctx = {}) {
  authorize(actor, "cms:write");
  await db.$transaction(async (tx) => {
    await lock(tx, SITE_KEY);
    const doc = await readSite(tx);
    if (!doc.draft) throw conflict("There is no draft");
    doc.draft = null;
    await writeSite(tx, doc);
    await audit({ actorId: actor.userId, action: "cms.site.discard", resource: "cms:site", requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return { ok: true };
}

export async function rollbackSite(actor: Actor | null, n: number, ctx: Ctx = {}) {
  authorize(actor, "cms:publish");
  await db.$transaction(async (tx) => {
    await lock(tx, SITE_KEY);
    const doc = await readSite(tx);
    const target = doc.history.find((h) => h.n === n);
    if (!target) throw notFound("Revision");
    if (doc.live) {
      doc.counter += 1;
      doc.history.push({ n: doc.counter, at: new Date().toISOString(), by: actor.userId, content: doc.live });
      doc.history = doc.history.slice(-20);
    }
    doc.live = target.content;
    await writeSite(tx, doc);
    await audit({ actorId: actor.userId, action: "cms.site.rollback", resource: "cms:site", meta: { toRevision: n }, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
  return { ok: true };
}

export type SitePreview = { featured: { id: string; slug: string | null; published: boolean }[]; banners: SiteContent["banners"]; testimonials: SiteContent["testimonials"] };

/** What the public site would show for a given content document (admin preview of draft or live). */
export async function previewSite(actor: Actor | null, which: "draft" | "live"): Promise<SitePreview & { content: SiteContent }> {
  authorize(actor, "cms:write");
  const doc = await readSite(db);
  const content = (which === "draft" ? doc.draft ?? doc.live : doc.live) ?? emptySiteContent();
  return { content, ...(await resolveSite(content, new Date())) };
}

async function resolveSite(content: SiteContent, now: Date): Promise<SitePreview> {
  const ids = content.home.featuredProjectIds;
  const rows = ids.length ? await db.project.findMany({ where: { id: { in: ids } }, select: { id: true, slug: true, status: true, deletedAt: true, publishedVersionId: true } }) : [];
  const t = now.getTime();
  return {
    featured: ids.map((id) => {
      const r = rows.find((x) => x.id === id);
      return { id, slug: r?.slug ?? null, published: !!r && r.status === "PUBLISHED" && !r.deletedAt && !!r.publishedVersionId };
    }),
    banners: content.banners.filter((b) => b.active && (!b.startsAt || Date.parse(b.startsAt) <= t) && (!b.endsAt || Date.parse(b.endsAt) > t)),
    testimonials: content.testimonials.filter((x) => x.published && x.consentRecorded),
  };
}

// ───────────────────────── Public readers (no auth; published only) ─────────────────────────

/** Live homepage content, banners, nav links and consented testimonials for the public site. Featured slugs are only those of currently published projects. */
export async function getPublicSiteContent(now = new Date()) {
  const doc = await readSite(db);
  const content = doc.live ?? emptySiteContent();
  const r = await resolveSite(content, now);
  return {
    home: { heroTitle: content.home.heroTitle, heroSubtitle: content.home.heroSubtitle, featuredSlugs: r.featured.filter((f) => f.published && f.slug).map((f) => f.slug!) },
    banners: r.banners,
    nav: content.nav,
    testimonials: r.testimonials.map(({ id, quote, author, role }) => ({ id, quote, author, role })),
  };
}

export type PublicPost = { slug: string; title: string; excerpt: string; body: string; publishedAt: Date; updatedAt: Date; seo: SeoFields };

export async function listPublishedPosts(page = 1, pageSize = 12) {
  const where = { status: "PUBLISHED" as const, publishedAt: { not: null } };
  const [total, rows] = await Promise.all([
    db.post.count({ where }),
    db.post.findMany({ where, orderBy: [{ publishedAt: "desc" }, { id: "asc" }], skip: (Math.max(page, 1) - 1) * pageSize, take: pageSize, select: { slug: true, title: true, excerpt: true, publishedAt: true } }),
  ]);
  return { total, pageCount: Math.max(1, Math.ceil(total / pageSize)), items: rows.map((r) => ({ slug: r.slug, title: r.title, excerpt: r.excerpt ?? "", publishedAt: r.publishedAt! })) };
}

export async function getPublishedPost(slug: string): Promise<PublicPost | null> {
  const r = await db.post.findFirst({ where: { slug, status: "PUBLISHED", publishedAt: { not: null } } });
  return r ? { slug: r.slug, title: r.title, excerpt: r.excerpt ?? "", body: r.body, publishedAt: r.publishedAt!, updatedAt: r.updatedAt, seo: readSeo(r.seo) } : null;
}

export async function getPublishedPage(slug: string) {
  const r = await db.cmsPage.findFirst({ where: { slug, status: "PUBLISHED" } });
  if (!r) return null;
  const parsed = CONTENT_SCHEMA.page.safeParse({ title: r.title, slug: r.slug, sections: (r.body as { sections?: unknown } | null)?.sections ?? [] });
  if (!parsed.success) return null;
  return { slug: r.slug, title: r.title, sections: parsed.data.sections, updatedAt: r.updatedAt, seo: readSeo(r.seo) };
}

export async function getPublishedLocality(slug: string) {
  const r = await db.locality.findFirst({ where: { slug, status: "PUBLISHED" } });
  if (!r) return null;
  const extras = await readLocalityExtras(db, r.id);
  return { id: r.id, content: toLocalityContent(r, extras), seo: readSeo(extras.seo) };
}

export async function listPublishedLocalityGuides() {
  const rows = await db.locality.findMany({ where: { status: "PUBLISHED" }, orderBy: [{ city: "asc" }, { name: "asc" }], select: { slug: true, name: true, city: true, description: true } });
  return rows;
}

/** URLs for the sitemap: published, indexable rows only. */
export async function listSitemapContent() {
  const [posts, pages, localities] = await Promise.all([
    db.post.findMany({ where: { status: "PUBLISHED", publishedAt: { not: null } }, select: { slug: true, seo: true, updatedAt: true } }),
    db.cmsPage.findMany({ where: { status: "PUBLISHED" }, select: { slug: true, seo: true, updatedAt: true } }),
    db.locality.findMany({ where: { status: "PUBLISHED" }, select: { id: true, slug: true } }),
  ]);
  const extras = localities.length ? await db.appSetting.findMany({ where: { key: { in: localities.map((l) => localityKey(l.id)) } } }) : [];
  const noindexLoc = new Set(extras.filter((e) => readSeo((e.value as LocalityExtras | null)?.seo).noindex).map((e) => e.key));
  return {
    posts: posts.filter((p) => !readSeo(p.seo).noindex).map((p) => ({ slug: p.slug, lastModified: p.updatedAt })),
    pages: pages.filter((p) => !readSeo(p.seo).noindex).map((p) => ({ slug: p.slug, lastModified: p.updatedAt })),
    localities: localities.filter((l) => !noindexLoc.has(localityKey(l.id))).map((l) => ({ slug: l.slug })),
  };
}

export async function cmsOverview(actor: Actor | null) {
  authorize(actor, "cms:write");
  const [posts, pages, localities, faqs] = await Promise.all([
    db.post.groupBy({ by: ["status"], _count: true }),
    db.cmsPage.groupBy({ by: ["status"], _count: true }),
    db.locality.groupBy({ by: ["status"], _count: true }),
    db.faq.groupBy({ by: ["published"], _count: true }),
  ]);
  const fold = (rows: { status: ContentStatus; _count: number }[]) => Object.fromEntries(rows.map((r) => [r.status, r._count])) as Partial<Record<ContentStatus, number>>;
  return {
    posts: fold(posts),
    pages: fold(pages),
    localities: fold(localities),
    faqs: { published: faqs.find((f) => f.published)?._count ?? 0, hidden: faqs.find((f) => !f.published)?._count ?? 0 },
  };
}
