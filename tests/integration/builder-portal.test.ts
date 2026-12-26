import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ForbiddenError } from "@/server/permissions";
import { createPartner, finalCleanup, newLead, newUnit, staff, world, type Actor } from "./helpers/finance-fixtures";
import { createProject, createUser, loadDb, PREFIX } from "./helpers/partner-fixtures";

let sessionActor: Actor | null = null;
vi.mock("@/server/auth/session", () => ({ getActor: async () => sessionActor }));

type Db = Awaited<ReturnType<typeof loadDb>>;
let db: Db;
let svc: typeof import("@/server/services/builder-portal");
let w: Awaited<ReturnType<typeof world>>;
let builderA: Actor;
let builderB: Actor;
let projectB: { id: string };
let partner: Awaited<ReturnType<typeof createPartner>>;
let unitA: { id: string; code: string };
let unitB: { id: string; code: string };

const builderActor = (userId: string, orgId: string): Actor => ({ userId, roles: ["BUILDER_USER"], builderOrgIds: [orgId], partnerId: null, partnerApproved: false, mfa: false });
const jsonReq = (url: string, method = "GET", body?: unknown) =>
  new Request(`http://localhost${url}`, { method, headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, body: body === undefined ? undefined : JSON.stringify(body) });

beforeAll(async () => {
  db = await loadDb();
  svc = await import("@/server/services/builder-portal");
  w = await world(db);
  const orgB = await db.organization.create({ data: { type: "BUILDER", name: `${PREFIX} borg2`, slug: `${PREFIX}-borg2` } });
  const profileB = await db.builderProfile.create({ data: { organizationId: orgB.id, name: `${PREFIX} builder two`, slug: `${PREFIX}-builder2` } });
  projectB = await createProject(db, profileB.id, w.superAdmin.userId, "PUBLISHED");
  builderA = builderActor((await createUser(db, "bldr-a", [{ role: "BUILDER_USER", orgId: w.builder.organizationId }])).id, w.builder.organizationId);
  builderB = builderActor((await createUser(db, "bldr-b", [{ role: "BUILDER_USER", orgId: orgB.id }])).id, orgB.id);
  partner = await createPartner(db, "bp");
  unitA = await newUnit(db, w.project.id);
  unitB = await newUnit(db, projectB.id);
});

afterAll(async () => {
  const builders = await db.builderProfile.findMany({ where: { slug: { startsWith: PREFIX } }, select: { id: true } });
  const reqs = await db.builderChangeRequest.findMany({ where: { builderId: { in: builders.map((b) => b.id) } }, select: { id: true } });
  const ids = reqs.map((r) => r.id);
  await db.notification.deleteMany({ where: { OR: ids.map((id) => ({ dedupeKey: { contains: id } })) } });
  await db.auditLog.deleteMany({ where: { resourceId: { in: ids } } });
  await db.builderChangeRequest.deleteMany({ where: { id: { in: ids } } });
  await finalCleanup(db);
  await db.$disconnect();
});

describe("scope isolation (service)", () => {
  it("lists only the actor's own projects and hides others with 404", async () => {
    const own = await svc.listBuilderProjects(builderA);
    expect(own.map((p) => p.id)).toEqual([w.project.id]);
    expect((await svc.listBuilderProjects(builderB)).map((p) => p.id)).toEqual([projectB.id]);
    await expect(svc.getBuilderProject(builderA, projectB.id)).rejects.toMatchObject({ status: 404 });
    await expect(svc.listBuilderUnits(builderA, projectB.id)).rejects.toMatchObject({ status: 404 });
    expect((await svc.listBuilderUnits(builderA, w.project.id)).items.map((u) => u.id)).toContain(unitA.id);
  });

  it("hides another builder's units from requests and bookings, visits and leads from lists", async () => {
    await expect(svc.submitInventoryRequest(builderA, projectB.id, { kind: "INVENTORY_STATUS", unitId: unitB.id, status: "UNAVAILABLE", reason: "probe" })).rejects.toMatchObject({ status: 404 });
    await expect(svc.submitInventoryRequest(builderA, w.project.id, { kind: "INVENTORY_STATUS", unitId: unitB.id, status: "UNAVAILABLE", reason: "probe" })).rejects.toMatchObject({ status: 404 });

    const lead = await newLead(db, null, "iso", `${PREFIX} Isolated Buyer`);
    await db.leadProjectInterest.create({ data: { leadId: lead.id, projectId: projectB.id } });
    const visit = await db.siteVisit.create({ data: { leadId: lead.id, projectId: projectB.id, status: "SCHEDULED", scheduledAt: new Date(Date.now() - 3_600_000) } });
    const booking = await db.booking.create({ data: { reference: `${PREFIX}-ISO`, leadId: lead.id, projectId: projectB.id, unitId: unitB.id, status: "HELD", holdExpiresAt: new Date(Date.now() + 3_600_000) } });

    expect(await svc.listBuilderLeads(builderA)).toHaveLength(0);
    expect(await svc.listBuilderBookings(builderA)).toHaveLength(0);
    expect(await svc.listBuilderVisits(builderA)).toHaveLength(0);
    expect(await svc.listBuilderLeads(builderB)).toHaveLength(1);

    await expect(svc.actOnBuilderBooking(builderA, booking.id, { action: "confirm", confirmationReference: "REF-1" })).rejects.toMatchObject({ status: 404 });
    await expect(svc.reportVisitOutcome(builderA, visit.id, { outcome: "COMPLETED" })).rejects.toMatchObject({ status: 404 });
    await expect(svc.submitMilestone(builderA, booking.id, { milestone: "AGREEMENT_SIGNED", occurredOn: "2026-01-01" })).rejects.toMatchObject({ status: 404 });
    expect((await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).status).toBe("HELD");
  });

  it("does not leak another builder's requests", async () => {
    const created = await svc.submitInventoryRequest(builderB, projectB.id, { kind: "INVENTORY_STATUS", unitId: unitB.id, status: "UNAVAILABLE", reason: "Reserved for staff" });
    expect((await svc.listBuilderRequests(builderA)).map((r) => r.id)).not.toContain(created.id);
    expect((await svc.listBuilderRequests(builderB)).map((r) => r.id)).toContain(created.id);
  });
});

describe("buyer privacy", () => {
  it("never returns full contact details to builders", async () => {
    const lead = await db.lead.create({
      data: { name: `${PREFIX}Rahul Sharma`, phone: "+919876543210", email: `${PREFIX}-rahul@example.test`, contactKey: `${PREFIX}-pii`, source: "PARTNER", status: "NEGOTIATION", ownerPartnerId: partner.profile.id, notes: "SECRET-NOTE" },
    });
    await db.leadProjectInterest.create({ data: { leadId: lead.id, projectId: w.project.id } });
    const unit = await newUnit(db, w.project.id);
    await db.unit.update({ where: { id: unit.id }, data: { status: "HOLD" } });
    await db.booking.create({ data: { reference: `${PREFIX}-PII`, leadId: lead.id, projectId: w.project.id, unitId: unit.id, status: "HELD", holdExpiresAt: new Date(Date.now() + 3_600_000) } });
    await db.siteVisit.create({ data: { leadId: lead.id, projectId: w.project.id, status: "SCHEDULED", scheduledAt: new Date(Date.now() + 86_400_000) } });

    const everything = JSON.stringify([await svc.listBuilderLeads(builderA), await svc.listBuilderBookings(builderA), await svc.listBuilderVisits(builderA), await svc.builderDashboard(builderA)]);
    expect(everything).toContain(`${PREFIX}Rahul`);
    expect(everything).toContain("+91 ******3210");
    for (const secret of ["Sharma", "9876543210", "rahul@example.test", "SECRET-NOTE", lead.id, lead.contactKey]) expect(everything).not.toContain(secret);
    expect(everything).not.toContain(partner.profile.companyName);
  });

  it("serves the same masked data through the API routes", async () => {
    sessionActor = builderA;
    const bookings = await import("@/app/api/builder/bookings/route");
    const res = await bookings.GET(jsonReq("/api/builder/bookings"), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("+91 ******3210");
    expect(text).not.toContain("9876543210");
    expect(text).not.toContain("Sharma");
  });

  it("anonymises the partner on commission claims", async () => {
    const lead = await newLead(db, partner.profile.id, "claim");
    const booking = await db.booking.create({ data: { reference: `${PREFIX}-CL`, leadId: lead.id, projectId: w.project.id, status: "BUILDER_CONFIRMED", agreedPricePaise: 100_000_00n } });
    const rule = await db.commissionRule.create({ data: { projectId: w.project.id, name: `${PREFIX} rule`, enabled: true } });
    const version = await db.commissionRuleVersion.create({ data: { ruleId: rule.id, number: 1, rateBps: 200, trigger: "BOOKING", effectiveFrom: new Date() } });
    await db.commissionClaim.create({ data: { partnerId: partner.profile.id, bookingId: booking.id, leadId: lead.id, ruleVersionId: version.id, snapshot: {}, amountPaise: 2_000_00n, status: "SUBMITTED" } });
    const claims = await svc.listBuilderClaims(builderA);
    expect(claims).toHaveLength(1);
    expect(claims[0]!.partnerLabel).toBe("Channel partner 1");
    const text = JSON.stringify(claims);
    expect(text).not.toContain(partner.profile.id);
    expect(text).not.toContain(partner.profile.companyName);
    expect(await svc.listBuilderClaims(builderB)).toHaveLength(0);
  });
});

describe("builders cannot mutate directly", () => {
  it("rejects inventory writes from a builder actor and only files a request", async () => {
    const inv = await import("@/server/services/inventory");
    await expect(inv.changeUnitStatus(builderA, unitA.id, { status: "UNAVAILABLE", expectedVersion: 0, reason: null })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(inv.updateUnit(builderA, unitA.id, { expectedVersion: 0, towerId: null, floorId: null, configurationId: null, pricePaise: 1 })).rejects.toBeInstanceOf(ForbiddenError);
    const projects = await import("@/server/services/projects");
    await expect(projects.saveDraft(builderA, w.project.id, { draft: {}, expectedUpdatedAt: new Date().toISOString() })).rejects.toBeInstanceOf(ForbiddenError);

    const before = await db.unit.findUniqueOrThrow({ where: { id: unitA.id } });
    const req = await svc.submitInventoryRequest(builderA, w.project.id, { kind: "UNIT_PRICE", unitId: unitA.id, pricePaise: 55_000_000, reason: "Revised price list" });
    const after = await db.unit.findUniqueOrThrow({ where: { id: unitA.id } });
    expect(after.pricePaise).toBe(before.pricePaise);
    expect(after.version).toBe(before.version);
    const stored = await db.builderChangeRequest.findUniqueOrThrow({ where: { id: req.id } });
    expect(stored).toMatchObject({ kind: "UNIT_PRICE", status: "PENDING", requestedById: builderA.userId });
    await expect(svc.submitInventoryRequest(builderA, w.project.id, { kind: "UNIT_PRICE", unitId: unitA.id, pricePaise: 56_000_000, reason: "Again" })).rejects.toMatchObject({ status: 409 });
  });

  it("validates request payloads", async () => {
    await expect(svc.submitProjectUpdate(builderA, w.project.id, { changes: {} })).rejects.toMatchObject({ name: "ZodError" });
    await expect(svc.submitProjectUpdate(builderA, w.project.id, { changes: { slug: "hijack" } })).rejects.toMatchObject({ name: "ZodError" });
    await expect(svc.submitProjectUpdate(builderA, w.project.id, { changes: { configurations: [{ label: "Nope", priceMinPaise: 1, priceMaxPaise: 2 }] } })).rejects.toMatchObject({ status: 422 });
    await expect(svc.submitInventoryRequest(builderA, w.project.id, { kind: "INVENTORY_STATUS", unitId: unitA.id, status: "AVAILABLE", reason: "same" })).rejects.toMatchObject({ status: 422 });
  });
});

describe("access guard", () => {
  it("blocks partners, staff without a builder membership and inactive memberships at service level", async () => {
    const partnerActor = partner.actor;
    const ops = w.ops;
    const noMembership: Actor = { userId: builderA.userId, roles: [], builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: false };
    const roleWithoutOrg: Actor = { ...builderA, builderOrgIds: [] };
    for (const who of [partnerActor, ops, noMembership, roleWithoutOrg]) {
      await expect(svc.listBuilderProjects(who)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(svc.builderDashboard(who)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(svc.listBuilderBookings(who)).rejects.toBeInstanceOf(ForbiddenError);
    }
    await expect(svc.listBuilderProjects(null)).rejects.toMatchObject({ status: 401 });
  });

  it("blocks a builder whose organisation was deactivated", async () => {
    await db.builderProfile.update({ where: { id: (await db.builderProfile.findFirstOrThrow({ where: { organizationId: builderB.builderOrgIds[0] } })).id }, data: { active: false } });
    await expect(svc.listBuilderProjects(builderB)).rejects.toBeInstanceOf(ForbiddenError);
    await db.builderProfile.updateMany({ where: { organizationId: builderB.builderOrgIds[0] }, data: { active: true } });
    expect(await svc.listBuilderProjects(builderB)).toHaveLength(1);
  });

  it("answers 403 at route level for non-builders and 404 for foreign ids", async () => {
    const projectsRoute = await import("@/app/api/builder/projects/route");
    const projectRoute = await import("@/app/api/builder/projects/[id]/route");
    const updateRoute = await import("@/app/api/builder/projects/[id]/update-request/route");
    const ctx = (id?: string) => ({ params: Promise.resolve<Record<string, string>>(id ? { id } : {}) });

    for (const who of [partner.actor, w.ops, staff(w.finance.userId, "FINANCE_APPROVER")]) {
      sessionActor = who;
      expect((await projectsRoute.GET(jsonReq("/api/builder/projects"), ctx())).status).toBe(403);
      expect((await updateRoute.POST(jsonReq(`/api/builder/projects/${w.project.id}/update-request`, "POST", { changes: { tagline: "x" } }), ctx(w.project.id))).status).toBe(403);
    }
    sessionActor = null;
    expect((await projectsRoute.GET(jsonReq("/api/builder/projects"), ctx())).status).toBe(401);

    sessionActor = builderA;
    expect((await projectsRoute.GET(jsonReq("/api/builder/projects"), ctx())).status).toBe(200);
    expect((await projectRoute.GET(jsonReq(`/api/builder/projects/${w.project.id}`), ctx(w.project.id))).status).toBe(200);
    expect((await projectRoute.GET(jsonReq(`/api/builder/projects/${projectB.id}`), ctx(projectB.id))).status).toBe(404);
    expect((await updateRoute.POST(jsonReq(`/api/builder/projects/${projectB.id}/update-request`, "POST", { changes: { tagline: "x" } }), ctx(projectB.id))).status).toBe(404);
    sessionActor = null;
  });
});

describe("booking confirmation and visit outcomes", () => {
  it("lets the owning builder confirm a hold with an audit trail", async () => {
    const lead = await newLead(db, partner.profile.id, "confirm");
    const unit = await newUnit(db, w.project.id);
    await db.unit.update({ where: { id: unit.id }, data: { status: "HOLD" } });
    const booking = await db.booking.create({ data: { reference: `${PREFIX}-OK`, leadId: lead.id, projectId: w.project.id, unitId: unit.id, status: "HELD", holdExpiresAt: new Date(Date.now() + 3_600_000), agreedPricePaise: 90_000_000n } });

    await expect(svc.actOnBuilderBooking(builderB, booking.id, { action: "confirm", confirmationReference: "REF-9" })).rejects.toMatchObject({ status: 404 });
    await expect(svc.actOnBuilderBooking(builderA, booking.id, { action: "confirm", confirmationReference: "" })).rejects.toMatchObject({ name: "ZodError" });
    await svc.actOnBuilderBooking(builderA, booking.id, { action: "confirm", confirmationReference: "ALLOT-2026-17" });

    const after = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(after).toMatchObject({ status: "BUILDER_CONFIRMED", confirmedById: builderA.userId });
    expect((await db.unit.findUniqueOrThrow({ where: { id: unit.id } })).status).toBe("BOOKED");
    expect(await db.auditLog.count({ where: { resourceId: booking.id, action: "builder.booking.confirm", actorId: builderA.userId } })).toBe(1);
    expect(await db.auditLog.count({ where: { resourceId: booking.id, action: "booking.confirm", actorId: builderA.userId } })).toBe(1);
    await expect(svc.actOnBuilderBooking(builderA, booking.id, { action: "reject", reason: "late change" })).rejects.toMatchObject({ status: 409 });
  });

  it("lets the builder reject a hold and releases the unit", async () => {
    const lead = await newLead(db, null, "reject");
    const unit = await newUnit(db, w.project.id);
    await db.unit.update({ where: { id: unit.id }, data: { status: "HOLD" } });
    const booking = await db.booking.create({ data: { reference: `${PREFIX}-NO`, leadId: lead.id, projectId: w.project.id, unitId: unit.id, status: "HELD", holdExpiresAt: new Date(Date.now() + 3_600_000) } });
    await svc.actOnBuilderBooking(builderA, booking.id, { action: "reject", reason: "Unit withdrawn" });
    expect((await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).status).toBe("REJECTED");
    expect((await db.unit.findUniqueOrThrow({ where: { id: unit.id } })).status).toBe("AVAILABLE");
  });

  it("records a visit outcome once, only after the visit time", async () => {
    const lead = await newLead(db, null, "visit");
    const past = await db.siteVisit.create({ data: { leadId: lead.id, projectId: w.project.id, status: "SCHEDULED", scheduledAt: new Date(Date.now() - 3_600_000) } });
    const future = await db.siteVisit.create({ data: { leadId: lead.id, projectId: w.project.id, status: "SCHEDULED", scheduledAt: new Date(Date.now() + 86_400_000) } });
    await expect(svc.reportVisitOutcome(builderA, future.id, { outcome: "COMPLETED" })).rejects.toMatchObject({ status: 409 });
    await svc.reportVisitOutcome(builderA, past.id, { outcome: "NO_SHOW", note: "Did not arrive" });
    await expect(svc.reportVisitOutcome(builderA, past.id, { outcome: "COMPLETED" })).rejects.toMatchObject({ status: 409 });
    expect(await db.visitEvent.count({ where: { visitId: past.id, kind: "builder_outcome" } })).toBe(1);
    expect((await db.siteVisit.findUniqueOrThrow({ where: { id: past.id } })).status).toBe("SCHEDULED");
    const listed = (await svc.listBuilderVisits(builderA)).find((v) => v.id === past.id)!;
    expect(listed.canReport).toBe(false);
    expect(listed.reportedOutcome?.text).toContain("No-show");
  });
});
