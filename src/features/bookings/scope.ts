import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { can, type Actor } from "@/server/permissions";

type Tx = Prisma.TransactionClient | typeof db;

/** Lead filter for staff: broad roles see everything, assignment-scoped roles only their own leads. */
export function staffLeadScope(actor: Actor): Prisma.LeadWhereInput {
  if (can(actor, "lead:read:all") || can(actor, "finance:read") || can(actor, "booking:confirm")) return { deletedAt: null };
  return { deletedAt: null, assignedToId: actor.userId };
}

export async function intSetting(tx: Tx, key: string, fallback: number, min: number, max: number): Promise<number> {
  const s = await tx.appSetting.findUnique({ where: { key } });
  const n = typeof s?.value === "number" ? s.value : Number(s?.value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

export const holdHours = (tx: Tx) => intSetting(tx, "booking.holdHours", 48, 1, 720);
export const staleHours = (tx: Tx) => intSetting(tx, "inventory.staleHours", 72, 1, 8760);
export const taxRateBps = (tx: Tx) => intSetting(tx, "finance.taxRateBps", 0, 0, 10_000);
