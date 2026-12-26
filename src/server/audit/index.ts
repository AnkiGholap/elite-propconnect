import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";

type Tx = Prisma.TransactionClient | typeof db;

export async function audit(
  entry: { actorId?: string | null; action: string; resource: string; resourceId?: string | null; meta?: Prisma.InputJsonValue; requestId?: string | null; ip?: string | null },
  tx: Tx = db,
) {
  await tx.auditLog.create({
    data: {
      actorId: entry.actorId ?? null,
      action: entry.action,
      resource: entry.resource,
      resourceId: entry.resourceId ?? null,
      meta: entry.meta,
      requestId: entry.requestId ?? null,
      ipAddress: entry.ip ?? null,
    },
  });
}
