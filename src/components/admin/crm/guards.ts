import "server-only";
import { redirect } from "next/navigation";
import { getActor } from "@/server/auth/session";
import { can, isStaff, type Actor } from "@/server/permissions";

async function staff(next: string): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (!isStaff(actor)) redirect("/forbidden");
  if (!actor.mfa && process.env.REQUIRE_STAFF_MFA !== "false") redirect("/account/security?mfa=required");
  return actor;
}

/** Lead screens: either lead scope qualifies; the services narrow the data to what the role may see. */
export async function requireLeadAccess(next: string): Promise<Actor> {
  const actor = await staff(next);
  if (!can(actor, "lead:read:all") && !can(actor, "lead:read:assigned")) redirect("/forbidden");
  return actor;
}

export const requireStaff = staff;
