import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { can, isStaff, type Actor } from "@/server/permissions";
import type { Permission } from "@/server/permissions/catalogue";

/** Resolves the current actor from the session cookie, or null. Cached per request. */
export const getActor = cache(async (): Promise<Actor | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return null;
  const user = await db.user.findUnique({
    where: { id: session.user.id },
    include: {
      memberships: { where: { active: true }, include: { organization: true } },
      partnerProfile: { select: { id: true, status: true } },
    },
  });
  if (!user || !user.active) return null;
  const roles = user.memberships.map((m) => m.role);
  if (user.partnerProfile) roles.push("CHANNEL_PARTNER");
  return {
    userId: user.id,
    roles: [...new Set(roles)],
    builderOrgIds: user.memberships.filter((m) => m.role === "BUILDER_USER").map((m) => m.organizationId),
    partnerId: user.partnerProfile?.id ?? null,
    partnerApproved: user.partnerProfile?.status === "APPROVED",
    mfa: user.twoFactorEnabled,
  };
});

/** Page guard: redirects anonymous users to login, and non-permitted users home. */
export async function requirePermission(permission: Permission, next = "/admin"): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (isStaff(actor) && !actor.mfa && process.env.REQUIRE_STAFF_MFA !== "false") redirect("/account/security?mfa=required");
  if (!can(actor, permission)) redirect("/forbidden");
  return actor;
}

export async function requirePartner(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/login?next=/partner");
  if (!actor.partnerId) redirect("/partner/register");
  return actor;
}

export async function requireBuilder(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/login?next=/builder");
  if (!actor.roles.includes("BUILDER_USER")) redirect("/forbidden");
  return actor;
}
