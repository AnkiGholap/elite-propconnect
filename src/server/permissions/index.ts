import type { RoleKey } from "@/generated/prisma/enums";
import { ROLE_PERMISSIONS, STAFF_ROLES, type Permission } from "./catalogue";

export type Actor = {
  userId: string;
  roles: RoleKey[];
  /** Builder organization ids the actor belongs to (BUILDER_USER scoping). */
  builderOrgIds: string[];
  partnerId: string | null;
  partnerApproved: boolean;
  mfa: boolean;
};

export class ForbiddenError extends Error {
  readonly status = 403;
  constructor(message = "Forbidden") {
    super(message);
  }
}
export class UnauthorizedError extends Error {
  readonly status = 401;
  constructor(message = "Authentication required") {
    super(message);
  }
}

export function can(actor: Actor | null, permission: Permission): boolean {
  if (!actor) return false;
  return actor.roles.some((r) => ROLE_PERMISSIONS[r]?.includes(permission));
}

export function isStaff(actor: Actor | null): boolean {
  return !!actor && actor.roles.some((r) => STAFF_ROLES.includes(r));
}

/** Throws if the actor lacks the permission. Staff additionally need an MFA-verified session. */
export function authorize(actor: Actor | null, permission: Permission): asserts actor is Actor {
  if (!actor) throw new UnauthorizedError();
  if (!can(actor, permission)) throw new ForbiddenError();
  if (isStaff(actor) && !actor.mfa && process.env.REQUIRE_STAFF_MFA !== "false") {
    throw new ForbiddenError("Multi-factor authentication required");
  }
}

/** Separation of duties check for approval-type actions. */
export function assertNotSelfApproval(actor: Actor, submitterId: string | null | undefined) {
  if (submitterId && submitterId === actor.userId) {
    throw new ForbiddenError("The submitter cannot approve their own request");
  }
}
