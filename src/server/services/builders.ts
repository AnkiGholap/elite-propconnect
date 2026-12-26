import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, type Actor } from "@/server/permissions";
import { HttpError, conflict, notFound } from "@/server/security/api";
import { builderCreateSchema, builderInputSchema, contactSchema, type BuilderCreateInput, type BuilderInput, type ContactInput } from "@/features/builders/schema";
import { slugify } from "@/features/projects/schema";
import type { Ctx } from "./projects";

type Tx = Prisma.TransactionClient;

async function uniqueBuilderSlug(tx: Tx, name: string) {
  const base = slugify(name) || "builder";
  for (let i = 1; i < 200; i++) {
    const candidate = i === 1 ? base : `${base.slice(0, 76)}-${i}`;
    const o = await tx.organization.findUnique({ where: { slug: candidate }, select: { id: true } });
    const b = await tx.builderProfile.findUnique({ where: { slug: candidate }, select: { id: true } });
    if (!o && !b) return candidate;
  }
  throw conflict("Could not generate a unique slug");
}

export type BuilderListQuery = { q?: string; active?: boolean; page?: number; pageSize?: number };

export async function listBuilders(actor: Actor | null, query: BuilderListQuery = {}) {
  authorize(actor, "builder:read");
  const pageSize = Math.min(Math.max(query.pageSize ?? 20, 1), 50);
  const page = Math.max(query.page ?? 1, 1);
  const where: Prisma.BuilderProfileWhereInput = {
    ...(query.active === undefined ? {} : { active: query.active }),
    ...(query.q?.trim() ? { name: { contains: query.q.trim(), mode: "insensitive" } } : {}),
  };
  const [total, rows] = await Promise.all([
    db.builderProfile.count({ where }),
    db.builderProfile.findMany({
      where,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: { id: true, name: true, slug: true, active: true, reraNumber: true, authorizationEvidenceKey: true, _count: { select: { projects: true, contacts: true } } },
    }),
  ]);
  return {
    items: rows.map((r) => ({ id: r.id, name: r.name, slug: r.slug, active: r.active, reraNumber: r.reraNumber, hasEvidence: !!r.authorizationEvidenceKey, projects: r._count.projects, contacts: r._count.contacts })),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function listBuilderOptions(actor: Actor | null, onlyActive = true) {
  authorize(actor, "builder:read");
  return db.builderProfile.findMany({ where: onlyActive ? { active: true } : {}, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 500 });
}

export async function getBuilder(actor: Actor | null, id: string) {
  authorize(actor, "builder:read");
  const b = await db.builderProfile.findUnique({ where: { id }, include: { contacts: { orderBy: { name: "asc" } }, _count: { select: { projects: true } } } });
  if (!b) throw notFound("Builder");
  return b;
}

export async function createBuilder(actor: Actor | null, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "builder:write");
  const input: BuilderCreateInput = builderCreateSchema.parse(raw);
  const { contacts, ...profile } = input;
  try {
    return await db.$transaction(async (tx) => {
      const slug = await uniqueBuilderSlug(tx, input.name);
      const org = await tx.organization.create({ data: { type: "BUILDER", name: input.name, slug } });
      const builder = await tx.builderProfile.create({
        data: { ...profile, organizationId: org.id, slug, contacts: { create: contacts } },
      });
      await audit({ actorId: actor.userId, action: "builder.create", resource: "builder", resourceId: builder.id, requestId: ctx.requestId, ip: ctx.ip }, tx);
      return { id: builder.id, slug };
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw conflict("A builder with this name already exists");
    throw e;
  }
}

export async function updateBuilder(actor: Actor | null, id: string, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "builder:write");
  const input: BuilderInput = builderInputSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const existing = await tx.builderProfile.findUnique({ where: { id }, select: { id: true, organizationId: true, name: true } });
    if (!existing) throw notFound("Builder");
    await tx.builderProfile.update({ where: { id }, data: input });
    if (existing.name !== input.name) await tx.organization.update({ where: { id: existing.organizationId }, data: { name: input.name } });
    await audit({ actorId: actor.userId, action: "builder.update", resource: "builder", resourceId: id, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
}

export async function setBuilderActive(actor: Actor | null, id: string, active: boolean, ctx: Ctx = {}) {
  authorize(actor, "builder:write");
  return db.$transaction(async (tx) => {
    const existing = await tx.builderProfile.findUnique({ where: { id }, select: { organizationId: true } });
    if (!existing) throw notFound("Builder");
    await tx.builderProfile.update({ where: { id }, data: { active } });
    await tx.organization.update({ where: { id: existing.organizationId }, data: { active } });
    await audit({ actorId: actor.userId, action: active ? "builder.activate" : "builder.deactivate", resource: "builder", resourceId: id, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
}

export async function addContact(actor: Actor | null, builderId: string, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "builder:write");
  const input: ContactInput = contactSchema.parse(raw);
  const builder = await db.builderProfile.findUnique({ where: { id: builderId }, select: { id: true, _count: { select: { contacts: true } } } });
  if (!builder) throw notFound("Builder");
  if (builder._count.contacts >= 50) throw new HttpError(422, "limit_reached", "Contact limit reached");
  return db.$transaction(async (tx) => {
    const c = await tx.builderContact.create({ data: { ...input, builderId } });
    await audit({ actorId: actor.userId, action: "builder.contact.add", resource: "builder", resourceId: builderId, requestId: ctx.requestId, ip: ctx.ip }, tx);
    return c;
  });
}

export async function removeContact(actor: Actor | null, builderId: string, contactId: string, ctx: Ctx = {}) {
  authorize(actor, "builder:write");
  return db.$transaction(async (tx) => {
    const { count } = await tx.builderContact.deleteMany({ where: { id: contactId, builderId } });
    if (count === 0) throw notFound("Contact");
    await audit({ actorId: actor.userId, action: "builder.contact.remove", resource: "builder", resourceId: builderId, requestId: ctx.requestId, ip: ctx.ip }, tx);
  });
}
