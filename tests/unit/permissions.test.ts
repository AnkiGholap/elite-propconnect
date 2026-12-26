import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoleKey } from "@/generated/prisma/enums";
import { PERMISSIONS, ROLE_PERMISSIONS, SEGREGATED, STAFF_ROLES } from "@/server/permissions/catalogue";
import { ForbiddenError, UnauthorizedError, assertNotSelfApproval, authorize, can, isStaff, type Actor } from "@/server/permissions";

const actor = (roles: RoleKey[], over: Partial<Actor> = {}): Actor => ({
  userId: "u1", roles, builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: true, ...over,
});

afterEach(() => vi.unstubAllEnvs());

describe("default deny", () => {
  it("denies every permission to anonymous callers", () => {
    for (const p of PERMISSIONS) expect(can(null, p)).toBe(false);
  });

  it("denies every permission to an actor with no roles", () => {
    for (const p of PERMISSIONS) expect(can(actor([]), p)).toBe(false);
  });

  it("grants nothing to partner and builder roles in the staff catalogue", () => {
    expect(ROLE_PERMISSIONS.CHANNEL_PARTNER).toEqual([]);
    expect(ROLE_PERMISSIONS.BUILDER_USER).toEqual([]);
    for (const p of PERMISSIONS) expect(can(actor(["CHANNEL_PARTNER", "BUILDER_USER"]), p)).toBe(false);
  });

  it("denies unknown roles instead of throwing", () => {
    expect(can(actor(["NOT_A_ROLE" as RoleKey]), "project:read")).toBe(false);
  });

  it("authorize throws Unauthorized for no actor and Forbidden for a missing permission", () => {
    expect(() => authorize(null, "project:read")).toThrow(UnauthorizedError);
    expect(() => authorize(actor(["SALES_EXECUTIVE"]), "payout:approve")).toThrow(ForbiddenError);
  });
});

describe("role matrix", () => {
  it("gives SUPER_ADMIN every permission", () => {
    for (const p of PERMISSIONS) expect(can(actor(["SUPER_ADMIN"]), p)).toBe(true);
  });

  it("keeps money and ad-spend approvals away from operations admins", () => {
    for (const p of ["commission:claim:approve", "payout:approve", "campaign:activate", "marketing:connect"] as const) {
      expect(can(actor(["OPERATIONS_ADMIN"]), p)).toBe(false);
    }
  });

  it("only finance and super admin approve payouts", () => {
    const allowed = (Object.keys(ROLE_PERMISSIONS) as RoleKey[]).filter((r) => ROLE_PERMISSIONS[r].includes("payout:approve")).sort();
    expect(allowed).toEqual(["FINANCE_APPROVER", "SUPER_ADMIN"]);
  });

  it("limits sales executives to assigned leads with no export", () => {
    const a = actor(["SALES_EXECUTIVE"]);
    expect(can(a, "lead:read:assigned")).toBe(true);
    expect(can(a, "lead:read:all")).toBe(false);
    expect(can(a, "lead:export")).toBe(false);
  });

  it("does not let content editors publish or approve", () => {
    for (const p of ["project:publish", "project:review", "cms:publish", "marketing:approve"] as const) {
      expect(can(actor(["PROJECT_EDITOR"]), p)).toBe(false);
      expect(can(actor(["MARKETING_EDITOR"]), p)).toBe(false);
    }
  });

  it("only references permissions that exist in the catalogue", () => {
    for (const role of Object.keys(ROLE_PERMISSIONS) as RoleKey[]) {
      for (const p of ROLE_PERMISSIONS[role]) expect(PERMISSIONS).toContain(p);
    }
  });
});

describe("segregation of duties", () => {
  it("rejects self-approval", () => {
    expect(() => assertNotSelfApproval(actor(["SUPER_ADMIN"]), "u1")).toThrow(ForbiddenError);
  });

  it("allows approval of another user's submission or an unattributed one", () => {
    expect(() => assertNotSelfApproval(actor(["SUPER_ADMIN"]), "u2")).not.toThrow();
    expect(() => assertNotSelfApproval(actor(["SUPER_ADMIN"]), null)).not.toThrow();
    expect(() => assertNotSelfApproval(actor(["SUPER_ADMIN"]), undefined)).not.toThrow();
  });

  it("marks approval-type permissions as segregated and they all exist", () => {
    for (const p of SEGREGATED) expect(PERMISSIONS).toContain(p);
    expect(SEGREGATED).toEqual(expect.arrayContaining(["payout:approve", "commission:claim:approve", "project:publish"]));
  });
});

describe("staff MFA requirement", () => {
  it("identifies staff roles", () => {
    expect(isStaff(actor(["FINANCE_APPROVER"]))).toBe(true);
    expect(isStaff(actor(["CHANNEL_PARTNER"]))).toBe(false);
    expect(isStaff(null)).toBe(false);
    for (const r of STAFF_ROLES) expect(isStaff(actor([r]))).toBe(true);
  });

  it("blocks staff without MFA even when the role holds the permission", () => {
    vi.stubEnv("REQUIRE_STAFF_MFA", "");
    expect(() => authorize(actor(["SUPER_ADMIN"], { mfa: false }), "project:read")).toThrow("Multi-factor authentication required");
  });

  it("allows staff with MFA", () => {
    vi.stubEnv("REQUIRE_STAFF_MFA", "");
    expect(() => authorize(actor(["SUPER_ADMIN"], { mfa: true }), "project:read")).not.toThrow();
  });

  it("only the explicit value 'false' disables the requirement", () => {
    vi.stubEnv("REQUIRE_STAFF_MFA", "0");
    expect(() => authorize(actor(["SUPER_ADMIN"], { mfa: false }), "project:read")).toThrow(ForbiddenError);
    vi.stubEnv("REQUIRE_STAFF_MFA", "false");
    expect(() => authorize(actor(["SUPER_ADMIN"], { mfa: false }), "project:read")).not.toThrow();
  });

  it("checks the permission before MFA so missing rights still report Forbidden", () => {
    vi.stubEnv("REQUIRE_STAFF_MFA", "");
    expect(() => authorize(actor(["SALES_EXECUTIVE"], { mfa: false }), "payout:approve")).toThrow("Forbidden");
  });
});
