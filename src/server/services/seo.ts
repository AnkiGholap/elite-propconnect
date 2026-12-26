import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, type Actor } from "@/server/permissions";
import { HttpError, conflict, notFound } from "@/server/security/api";
import { siteUrl } from "@/features/public/site";
import { seoFieldsSchema, readSeo, type SeoEntityKind, type SeoFields } from "@/features/seo/schema";
import { canApprove, isSafeUrlOrPath, isSameSite, seoChecklist, type CheckItem } from "@/features/seo/checks";
import {
  MAX_REDIRECT_RULES,
  analyseRules,
  hasBlockingIssues,
  normalizePath,
  redirectInputSchema,
  resolveWithRules,
  validateTarget,
  type RedirectRule,
  type ResolvedRedirect,
  type RuleIssue,
} from "@/features/seo/redirects";
import { evaluatePages, extractFacts, internalLinks, summarise, type AuditIssue, type AuditPage } from "@/features/seo/audit";
import { MAX_PLAN_ITEMS, PLAN_KINDS, type PlanKind } from "@/features/seo/planning";
import type { Ctx } from "./projects";

type Tx = Prisma.TransactionClient;

const KEY_REDIRECTS = "seo.redirects";
const KEY_AUDIT_LAST = "seo.audit.last";
const KEY_AUDIT_RUNNING = "seo.audit.running";
const localityKey = (id: string) => `cms.locality.${id}`;

/** Read-modify-write of one AppSetting under a transaction-scoped advisory lock so concurrent edits cannot lose updates. */
async function mutateSetting<T>(key: string, fallback: T, fn: (current: T, tx: Tx) => Promise<T> | T): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`setting:${key}`}))`;
    const row = await tx.appSetting.findUnique({ where: { key } });
    const next = await fn((row?.value as T | undefined) ?? fallback, tx);
    await tx.appSetting.upsert({ where: { key }, create: { key, value: next as Prisma.InputJsonValue }, update: { value: next as Prisma.InputJsonValue } });
    return next;
  });
}

async function readSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.appSetting.findUnique({ where: { key } });
  return (row?.value as T | undefined) ?? fallback;
}

// ───────────────────────── Redirects ─────────────────────────

let ruleCache: { at: number; rules: RedirectRule[] } | null = null;
const RULE_CACHE_MS = 30_000;
const invalidateRules = () => {
  ruleCache = null;
};

async function loadRules(): Promise<RedirectRule[]> {
  if (ruleCache && Date.now() - ruleCache.at < RULE_CACHE_MS) return ruleCache.rules;
  const raw = await readSetting<unknown>(KEY_REDIRECTS, []);
  const rules = Array.isArray(raw) ? (raw as RedirectRule[]).filter((r) => r && typeof r.from === "string" && typeof r.to === "string") : [];
  ruleCache = { at: Date.now(), rules };
  return rules;
}

/**
 * Resolves a request path to a redirect, or null. Safe to call from the not-found path: it only ever returns
 * same-site root-relative targets. Covers manual rules (`seo.redirects`) and renamed project slugs.
 */
export async function resolveRedirect(path: string): Promise<ResolvedRedirect | null> {
  const normal = normalizePath(path);
  if (!normal) return null;
  try {
    const manual = resolveWithRules(await loadRules(), normal);
    if (manual && validateTarget(manual.to, siteUrl()).ok) return manual;
    const m = /^\/projects\/([^/]+)$/.exec(normal);
    if (m) {
      const old = await db.slugRedirect.findUnique({
        where: { oldSlug: decodeURIComponent(m[1]!) },
        select: { project: { select: { slug: true, status: true, deletedAt: true } } },
      });
      const p = old?.project;
      if (p?.slug && p.status === "PUBLISHED" && !p.deletedAt && `/projects/${p.slug}` !== normal) return { to: `/projects/${encodeURIComponent(p.slug)}`, status: 301 };
    }
  } catch {
    return null;
  }
  return null;
}

export async function listRedirects(actor: Actor | null) {
  authorize(actor, "seo:manage");
  const rules = await readSetting<RedirectRule[]>(KEY_REDIRECTS, []);
  return { rules, issues: analyseRules(rules) };
}

function toRule(raw: unknown, id: string): RedirectRule {
  const input = redirectInputSchema.parse(raw);
  const from = normalizePath(input.from);
  if (!from) throw new HttpError(422, "validation_error", "Invalid input", { from: "Source must be a path such as /old-page" });
  const target = validateTarget(input.to, siteUrl());
  if (!target.ok) throw new HttpError(422, "validation_error", "Invalid input", { to: target.reason });
  return { id, from, to: target.target, status: input.status, enabled: input.enabled, ...(input.note ? { note: input.note } : {}) };
}

function assertNoBlocking(rules: RedirectRule[], changedId: string) {
  const issues: RuleIssue[] = analyseRules(rules).filter((i) => i.ruleIds.includes(changedId));
  if (hasBlockingIssues(issues)) {
    const first = issues.find((i) => i.severity === "error")!;
    throw conflict(first.message);
  }
}

export async function createRedirect(actor: Actor | null, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "seo:manage");
  const rule = toRule(raw, randomUUID());
  await mutateSetting<RedirectRule[]>(KEY_REDIRECTS, [], async (rules, tx) => {
    if (rules.length >= MAX_REDIRECT_RULES) throw conflict(`At most ${MAX_REDIRECT_RULES} redirects are supported`);
    const next = [...rules, rule];
    assertNoBlocking(next, rule.id);
    await audit({ actorId: actor.userId, action: "seo.redirect.create", resource: "redirect", resourceId: rule.id, meta: { from: rule.from, to: rule.to, status: rule.status }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return next;
  });
  invalidateRules();
  return rule;
}

export async function updateRedirect(actor: Actor | null, id: string, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "seo:manage");
  const rule = toRule(raw, id);
  await mutateSetting<RedirectRule[]>(KEY_REDIRECTS, [], async (rules, tx) => {
    if (!rules.some((r) => r.id === id)) throw notFound("Redirect");
    const next = rules.map((r) => (r.id === id ? rule : r));
    assertNoBlocking(next, id);
    await audit({ actorId: actor.userId, action: "seo.redirect.update", resource: "redirect", resourceId: id, meta: { from: rule.from, to: rule.to, status: rule.status, enabled: rule.enabled }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return next;
  });
  invalidateRules();
  return rule;
}

export async function deleteRedirect(actor: Actor | null, id: string, ctx: Ctx = {}) {
  authorize(actor, "seo:manage");
  await mutateSetting<RedirectRule[]>(KEY_REDIRECTS, [], async (rules, tx) => {
    const found = rules.find((r) => r.id === id);
    if (!found) throw notFound("Redirect");
    await audit({ actorId: actor.userId, action: "seo.redirect.delete", resource: "redirect", resourceId: id, meta: { from: found.from, to: found.to }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return rules.filter((r) => r.id !== id);
  });
  invalidateRules();
}

// ───────────────────────── Entity SEO ─────────────────────────

export type SeoEntity = {
  kind: SeoEntityKind;
  id: string;
  title: string;
  slug: string;
  status: string;
  path: string;
  seo: SeoFields;
  checklist: CheckItem[];
};

const PATH_PREFIX: Record<SeoEntityKind, string> = { post: "/blog/", page: "/pages/", locality: "/guides/" };

function build(kind: SeoEntityKind, row: { id: string; title: string; slug: string; status: string }, seoRaw: unknown): SeoEntity {
  const seo = readSeo(seoRaw);
  return { kind, id: row.id, title: row.title, slug: row.slug, status: row.status, path: `${PATH_PREFIX[kind]}${row.slug}`, seo, checklist: seoChecklist(seo, row.title, siteUrl()) };
}

async function localitySeo(ids: string[]) {
  const rows = await db.appSetting.findMany({ where: { key: { in: ids.map(localityKey) } } });
  return new Map(rows.map((r) => [r.key, (r.value as { seo?: unknown } | null)?.seo]));
}

export async function listSeoEntities(actor: Actor | null, kind?: SeoEntityKind): Promise<SeoEntity[]> {
  authorize(actor, "seo:manage");
  const out: SeoEntity[] = [];
  if (!kind || kind === "post") {
    const rows = await db.post.findMany({ orderBy: { updatedAt: "desc" }, take: 300, select: { id: true, title: true, slug: true, status: true, seo: true } });
    out.push(...rows.map((r) => build("post", r, r.seo)));
  }
  if (!kind || kind === "page") {
    const rows = await db.cmsPage.findMany({ orderBy: { updatedAt: "desc" }, take: 300, select: { id: true, title: true, slug: true, status: true, seo: true } });
    out.push(...rows.map((r) => build("page", r, r.seo)));
  }
  if (!kind || kind === "locality") {
    const rows = await db.locality.findMany({ orderBy: [{ city: "asc" }, { name: "asc" }], take: 300, select: { id: true, name: true, city: true, slug: true, status: true } });
    const seo = await localitySeo(rows.map((r) => r.id));
    out.push(...rows.map((r) => build("locality", { id: r.id, title: `${r.name}, ${r.city}`, slug: r.slug, status: r.status }, seo.get(localityKey(r.id)))));
  }
  return out;
}

export async function getSeoEntity(actor: Actor | null, kind: SeoEntityKind, id: string): Promise<SeoEntity> {
  authorize(actor, "seo:manage");
  return loadEntity(db, kind, id);
}

async function loadEntity(tx: Tx | typeof db, kind: SeoEntityKind, id: string): Promise<SeoEntity> {
  if (kind === "post") {
    const r = await tx.post.findUnique({ where: { id }, select: { id: true, title: true, slug: true, status: true, seo: true } });
    if (!r) throw notFound("Post");
    return build("post", r, r.seo);
  }
  if (kind === "page") {
    const r = await tx.cmsPage.findUnique({ where: { id }, select: { id: true, title: true, slug: true, status: true, seo: true } });
    if (!r) throw notFound("Page");
    return build("page", r, r.seo);
  }
  const r = await tx.locality.findUnique({ where: { id }, select: { id: true, name: true, city: true, slug: true, status: true } });
  if (!r) throw notFound("Locality");
  const row = await tx.appSetting.findUnique({ where: { key: localityKey(id) } });
  return build("locality", { id: r.id, title: `${r.name}, ${r.city}`, slug: r.slug, status: r.status }, (row?.value as { seo?: unknown } | null)?.seo);
}

async function writeEntitySeo(tx: Tx, kind: SeoEntityKind, id: string, seo: SeoFields) {
  const data = seo as unknown as Prisma.InputJsonValue;
  if (kind === "post") await tx.post.update({ where: { id }, data: { seo: data } });
  else if (kind === "page") await tx.cmsPage.update({ where: { id }, data: { seo: data } });
  else {
    const key = localityKey(id);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`setting:${key}`}))`;
    const row = await tx.appSetting.findUnique({ where: { key } });
    const current = row?.value && typeof row.value === "object" && !Array.isArray(row.value) ? (row.value as Record<string, unknown>) : {};
    const value = { ...current, seo } as unknown as Prisma.InputJsonValue;
    await tx.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }
}

const editableSchema = seoFieldsSchema.pick({ title: true, description: true, canonical: true, ogTitle: true, ogDescription: true, ogImage: true, noindex: true });

/** Saves SEO fields. Any edit withdraws a previous approval; approval is a separate, explicit step. */
export async function updateEntitySeo(actor: Actor | null, kind: SeoEntityKind, id: string, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "seo:manage");
  const input = editableSchema.parse(raw);
  const fields: Record<string, string> = {};
  if (input.canonical && !isSameSite(input.canonical, siteUrl())) fields.canonical = "Canonical must be a path or a URL on this site";
  if (input.ogImage && !isSafeUrlOrPath(input.ogImage)) fields.ogImage = "Image must be a path or http(s) URL";
  if (Object.keys(fields).length) throw new HttpError(422, "validation_error", "Invalid input", fields);
  return db.$transaction(async (tx) => {
    const before = await loadEntity(tx, kind, id);
    const seo: SeoFields = { ...input, approved: false, approvedBy: null, approvedAt: null };
    await writeEntitySeo(tx, kind, id, seo);
    await audit({ actorId: actor.userId, action: "seo.entity.update", resource: `seo:${kind}`, resourceId: id, meta: { wasApproved: before.seo.approved }, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return build(kind, { id, title: before.title, slug: before.slug, status: before.status }, seo);
  });
}

export async function setSeoApproval(actor: Actor | null, kind: SeoEntityKind, id: string, approved: boolean, ctx: Ctx = {}) {
  authorize(actor, "seo:manage");
  return db.$transaction(async (tx) => {
    const entity = await loadEntity(tx, kind, id);
    if (approved && !canApprove(entity.checklist)) {
      const failing = entity.checklist.filter((c) => c.status === "fail").map((c) => c.label);
      throw conflict(`Fix these checks before approving: ${failing.join(", ")}`);
    }
    const seo: SeoFields = approved
      ? { ...entity.seo, approved: true, approvedBy: actor.userId, approvedAt: new Date().toISOString() }
      : { ...entity.seo, approved: false, approvedBy: null, approvedAt: null };
    await writeEntitySeo(tx, kind, id, seo);
    await audit({ actorId: actor.userId, action: approved ? "seo.entity.approve" : "seo.entity.unapprove", resource: `seo:${kind}`, resourceId: id, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return build(kind, entity, seo);
  });
}

// ───────────────────────── Planning (keywords, calendar) ─────────────────────────

type PlanRow = { id: string; createdAt: string } & Record<string, unknown>;

export async function listPlan(actor: Actor | null, kind: PlanKind): Promise<PlanRow[]> {
  authorize(actor, "seo:manage");
  return readSetting<PlanRow[]>(PLAN_KINDS[kind].key, []);
}

export async function createPlanItem(actor: Actor | null, kind: PlanKind, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "seo:manage");
  const input = PLAN_KINDS[kind].schema.parse(raw);
  const item: PlanRow = { ...input, id: randomUUID(), createdAt: new Date().toISOString() };
  await mutateSetting<PlanRow[]>(PLAN_KINDS[kind].key, [], async (rows, tx) => {
    if (rows.length >= MAX_PLAN_ITEMS) throw conflict(`At most ${MAX_PLAN_ITEMS} items are supported`);
    await audit({ actorId: actor.userId, action: `seo.${kind}.create`, resource: `seo:${kind}`, resourceId: item.id, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return [...rows, item];
  });
  return item;
}

export async function updatePlanItem(actor: Actor | null, kind: PlanKind, id: string, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "seo:manage");
  const input = PLAN_KINDS[kind].schema.parse(raw);
  let updated: PlanRow | null = null;
  await mutateSetting<PlanRow[]>(PLAN_KINDS[kind].key, [], async (rows, tx) => {
    const existing = rows.find((r) => r.id === id);
    if (!existing) throw notFound("Item");
    updated = { ...input, id, createdAt: existing.createdAt };
    await audit({ actorId: actor.userId, action: `seo.${kind}.update`, resource: `seo:${kind}`, resourceId: id, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return rows.map((r) => (r.id === id ? updated! : r));
  });
  return updated;
}

export async function deletePlanItem(actor: Actor | null, kind: PlanKind, id: string, ctx: Ctx = {}) {
  authorize(actor, "seo:manage");
  await mutateSetting<PlanRow[]>(PLAN_KINDS[kind].key, [], async (rows, tx) => {
    if (!rows.some((r) => r.id === id)) throw notFound("Item");
    await audit({ actorId: actor.userId, action: `seo.${kind}.delete`, resource: `seo:${kind}`, resourceId: id, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return rows.filter((r) => r.id !== id);
  });
}

// ───────────────────────── Integrations (honest status) ─────────────────────────

export type IntegrationStatus = {
  id: "ga4" | "search_console";
  name: string;
  status: "NOT_CONFIGURED" | "TAG_ONLY" | "CREDENTIALS_PRESENT";
  detail: string;
  source: string;
  dateRange: string | null;
  lastSync: string | null;
};

export function getIntegrationStatuses(): IntegrationStatus[] {
  const ga = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  const gsc = !!process.env.GSC_SITE_URL && !!process.env.GSC_CLIENT_EMAIL && !!process.env.GSC_PRIVATE_KEY;
  return [
    {
      id: "ga4",
      name: "Google Analytics 4",
      status: ga ? "TAG_ONLY" : "NOT_CONFIGURED",
      detail: ga
        ? "The measurement tag loads only for visitors who accept analytics cookies. Report data is not imported into this dashboard; view it in Google Analytics."
        : "Set NEXT_PUBLIC_GA_MEASUREMENT_ID to enable the consent-gated tag. No analytics script loads until then.",
      source: "Google Analytics 4 (not imported)",
      dateRange: null,
      lastSync: null,
    },
    {
      id: "search_console",
      name: "Google Search Console",
      status: gsc ? "CREDENTIALS_PRESENT" : "NOT_CONFIGURED",
      detail: gsc
        ? "Credentials are present, but no data sync is enabled in this build. No impressions, clicks or rankings are shown."
        : "Needs a verified property and service-account credentials (GSC_SITE_URL, GSC_CLIENT_EMAIL, GSC_PRIVATE_KEY). Nothing is shown until data is actually synced.",
      source: "Google Search Console (not synced)",
      dateRange: null,
      lastSync: null,
    },
  ];
}

// ───────────────────────── Site audit ─────────────────────────

const AUDIT_MAX_PAGES = 150;
const AUDIT_MAX_LINK_CHECKS = 100;
const AUDIT_CONCURRENCY = 5;
const AUDIT_TIMEOUT_MS = 8000;
const AUDIT_MAX_BYTES = 1_500_000;
const AUDIT_LOCK_MS = 10 * 60_000;
const FIXED_PATHS = ["/", "/projects", "/builders", "/partners", "/about", "/contact", "/faq", "/privacy", "/terms", "/grievance", "/blog"];
const LINK_SKIP = /^\/(api|admin|_next|media|partner|builder|account|login|register)(\/|$)/;

export type SiteAuditResult = {
  startedAt: string;
  finishedAt: string;
  origin: string;
  source: string;
  pagesChecked: number;
  linksChecked: number;
  truncated: boolean;
  summary: ReturnType<typeof summarise>;
  issues: AuditIssue[];
  pages: AuditPage[];
  disclaimer: string;
};

async function collectPaths(): Promise<{ paths: string[]; truncated: boolean }> {
  const { listSitemapProjects } = await import("./public-projects");
  const [projects, posts, pages, localities] = await Promise.all([
    listSitemapProjects(),
    db.post.findMany({ where: { status: "PUBLISHED" }, select: { slug: true } }),
    db.cmsPage.findMany({ where: { status: "PUBLISHED" }, select: { slug: true } }),
    db.locality.findMany({ where: { status: "PUBLISHED" }, select: { slug: true } }),
  ]);
  const all = [
    ...FIXED_PATHS,
    ...projects.map((p) => `/projects/${p.slug}`),
    ...posts.map((p) => `/blog/${p.slug}`),
    ...pages.map((p) => `/pages/${p.slug}`),
    ...localities.map((p) => `/guides/${p.slug}`),
  ];
  const unique = [...new Set(all)];
  return { paths: unique.slice(0, AUDIT_MAX_PAGES), truncated: unique.length > AUDIT_MAX_PAGES };
}

/** Only ever requests URLs on the configured site origin; redirects are never followed automatically. */
async function fetchInternal(origin: string, path: string, readBody: boolean) {
  const url = new URL(path, origin);
  if (url.origin !== origin) throw new Error("Blocked: URL is outside the site origin");
  const res = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(AUDIT_TIMEOUT_MS),
    headers: { accept: "text/html", "user-agent": "EPC-SiteAudit/1.0" },
    cache: "no-store",
  });
  let html = "";
  if (readBody && res.status >= 200 && res.status < 300 && res.body) {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > AUDIT_MAX_BYTES) {
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
    html = Buffer.concat(chunks).toString("utf8");
  } else {
    await res.body?.cancel().catch(() => undefined);
  }
  return { status: res.status, location: res.headers.get("location"), html };
}

async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!);
      }
    }),
  );
  return out;
}

export async function getLastAudit(actor: Actor | null): Promise<SiteAuditResult | null> {
  authorize(actor, "seo:manage");
  const raw = await readSetting<unknown>(KEY_AUDIT_LAST, null);
  return raw && typeof raw === "object" ? (raw as SiteAuditResult) : null;
}

export async function runSiteAudit(actor: Actor | null, ctx: Ctx = {}): Promise<SiteAuditResult> {
  authorize(actor, "seo:manage");
  const origin = new URL(siteUrl()).origin;

  const running = await readSetting<{ startedAt?: string } | null>(KEY_AUDIT_RUNNING, null);
  if (running?.startedAt && Date.now() - Date.parse(running.startedAt) < AUDIT_LOCK_MS) throw conflict("An audit is already running. Try again in a few minutes.");
  const startedAt = new Date().toISOString();
  await db.appSetting.upsert({ where: { key: KEY_AUDIT_RUNNING }, create: { key: KEY_AUDIT_RUNNING, value: { startedAt } }, update: { value: { startedAt } } });

  try {
    const { paths, truncated } = await collectPaths();
    const linkSources = new Map<string, string>();
    const pages = await pool(paths, AUDIT_CONCURRENCY, async (path): Promise<AuditPage> => {
      const base = { path, title: null, description: null, h1Count: 0, canonical: null, noindex: false, imagesMissingAlt: 0, textLength: 0 };
      try {
        const r = await fetchInternal(origin, path, true);
        if (r.status >= 300 && r.status < 400) return { ...base, status: r.status, redirectTo: r.location };
        if (r.status !== 200) return { ...base, status: r.status };
        const f = extractFacts(r.html);
        for (const l of internalLinks(f.links, origin, new URL(path, origin).toString())) {
          const clean = l.split("?")[0]!;
          if (!LINK_SKIP.test(clean) && !linkSources.has(clean)) linkSources.set(clean, path);
        }
        return { path, status: 200, title: f.title, description: f.description, h1Count: f.h1Count, canonical: f.canonical, noindex: f.noindex, imagesMissingAlt: f.imagesMissingAlt, textLength: f.textLength };
      } catch (e) {
        return { ...base, status: 0, error: e instanceof Error && e.name === "TimeoutError" ? "Timed out" : "Request failed" };
      }
    });

    const crawled = new Set(paths);
    const toCheck = [...linkSources.entries()].filter(([l]) => !crawled.has(l)).slice(0, AUDIT_MAX_LINK_CHECKS);
    const broken: AuditIssue[] = [];
    await pool(toCheck, AUDIT_CONCURRENCY, async ([link, from]) => {
      try {
        const r = await fetchInternal(origin, link, false);
        if (r.status >= 400) broken.push({ type: "broken_link", severity: "error", path: from, detail: `Links to ${link} which responds ${r.status}` });
      } catch {
        broken.push({ type: "broken_link", severity: "warning", path: from, detail: `Link ${link} could not be checked` });
      }
    });

    const issues = [...evaluatePages(pages, origin), ...broken];
    const result: SiteAuditResult = {
      startedAt,
      finishedAt: new Date().toISOString(),
      origin,
      source: "Internal crawl of published URLs",
      pagesChecked: pages.length,
      linksChecked: toCheck.length,
      truncated,
      summary: summarise(issues),
      issues: issues.slice(0, 1000),
      pages,
      disclaimer: "This audit checks technical on-page signals only. It does not measure rankings or indexing, and neither can be guaranteed.",
    };
    await db.appSetting.upsert({
      where: { key: KEY_AUDIT_LAST },
      create: { key: KEY_AUDIT_LAST, value: result as unknown as Prisma.InputJsonValue },
      update: { value: result as unknown as Prisma.InputJsonValue },
    });
    await audit({ actorId: actor.userId, action: "seo.audit.run", resource: "seo:audit", meta: { pages: result.pagesChecked, errors: result.summary.errors, warnings: result.summary.warnings }, requestId: ctx.requestId, ip: ctx.ip });
    return result;
  } finally {
    await db.appSetting.delete({ where: { key: KEY_AUDIT_RUNNING } }).catch(() => undefined);
  }
}

export async function getSeoOverview(actor: Actor | null) {
  authorize(actor, "seo:manage");
  const [last, entities, redirects] = await Promise.all([getLastAudit(actor), listSeoEntities(actor), readSetting<RedirectRule[]>(KEY_REDIRECTS, [])]);
  return {
    audit: last,
    integrations: getIntegrationStatuses(),
    entities: {
      total: entities.length,
      published: entities.filter((e) => e.status === "PUBLISHED").length,
      unapprovedPublished: entities.filter((e) => e.status === "PUBLISHED" && !e.seo.approved).length,
    },
    redirects: { total: redirects.length, issues: analyseRules(redirects).length },
  };
}
