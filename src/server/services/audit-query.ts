import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { db } from "@/server/db";
import { authorize, type Actor } from "@/server/permissions";
import { redactMeta } from "./audit-redact";

/** Audit log reader. Requires audit:read. Metadata is redacted before it leaves the service. */

export const AUDIT_PAGE_SIZE = 50;
export { redactMeta };

const filterSchema = z.object({
  action: z.string().trim().max(80).optional().catch(undefined),
  resource: z.string().trim().max(60).optional().catch(undefined),
  actorId: z.string().trim().max(40).optional().catch(undefined),
  resourceId: z.string().trim().max(60).optional().catch(undefined),
  from: z.coerce.date().optional().catch(undefined),
  to: z.coerce.date().optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
});
export type AuditFilters = z.infer<typeof filterSchema>;

export function parseAuditFilters(raw: Record<string, string | string[] | undefined>): AuditFilters {
  const flat: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(raw)) flat[k] = (Array.isArray(v) ? v[0] : v) || undefined;
  return filterSchema.parse(flat);
}

export async function listAudit(actor: Actor | null, filters: AuditFilters) {
  authorize(actor, "audit:read");
  const to = filters.to ? new Date(filters.to.getTime() + 86_400_000 - 1) : undefined;
  const where: Prisma.AuditLogWhereInput = {
    ...(filters.action ? { action: { startsWith: filters.action, mode: "insensitive" } } : {}),
    ...(filters.resource ? { resource: filters.resource } : {}),
    ...(filters.actorId ? { actorId: filters.actorId } : {}),
    ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
    ...(filters.from || to ? { createdAt: { ...(filters.from ? { gte: filters.from } : {}), ...(to ? { lte: to } : {}) } } : {}),
  };
  const [total, rows, resources] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (filters.page - 1) * AUDIT_PAGE_SIZE, take: AUDIT_PAGE_SIZE }),
    db.auditLog.findMany({ distinct: ["resource"], select: { resource: true }, orderBy: { resource: "asc" }, take: 100 }),
  ]);
  const ids = [...new Set(rows.map((r) => r.actorId).filter((i): i is string => !!i))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  return {
    items: rows.map((r) => ({
      id: r.id,
      at: r.createdAt,
      action: r.action,
      resource: r.resource,
      resourceId: r.resourceId,
      actorId: r.actorId,
      actorName: r.actorId ? (names.get(r.actorId) ?? "Unknown user") : "System",
      ip: r.ipAddress,
      requestId: r.requestId,
      meta: r.meta === null ? null : redactMeta(r.meta),
    })),
    total,
    page: filters.page,
    pageCount: Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE)),
    resources: resources.map((r) => r.resource),
  };
}
