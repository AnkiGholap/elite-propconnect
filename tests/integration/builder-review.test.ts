import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ForbiddenError } from "@/server/permissions";
import { finalCleanup, newLead, newUnit, staff, world, type Actor } from "./helpers/finance-fixtures";
import { createUser, loadDb, PREFIX } from "./helpers/partner-fixtures";

type Db = Awaited<ReturnType<typeof loadDb>>;
let db: Db;
let svc: typeof import("@/server/services/builder-portal");
let w: Awaited<ReturnType<typeof world>>;
let builder: Actor;

const builderActor = (userId: string, orgId: string): Actor => ({ userId, roles: ["BUILDER_USER"], builderOrgIds: [orgId], partnerId: null, partnerApproved: false, mfa: false });

beforeAll(async () => {
  db = await loadDb();
  svc = await import("@/server/services/builder-portal");
  w = await world(db);
  builder = builderActor((await createUser(db, "rv-builder", [{ role: "BUILDER_USER", orgId: w.builder.organizationId }])).id, w.builder.organizationId);
  const draft = (await db.project.findUniqueOrThrow({ where: { id: w.project.id } })).draft as Record<string, unknown>;
  await db.project.update({
    where: { id: w.project.id },
    data: { draft: { ...draft, tagline: "Old tagline", configurations: [{ type: "APARTMENT", bedrooms: 2, label: "2 BHK", carpetAreaSqft: 900, priceMinPaise: 50_000_000, priceMaxPaise: 60_000_000 }] } },
  });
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

describe("approval applies the change", () => {
  it("applies a unit status change through the inventory service with audit and notification", async () => {
    const unit = await newUnit(db, w.project.id);
    const req = await svc.submitInventoryRequest(builder, w.project.id, { kind: "INVENTORY_STATUS", unitId: unit.id, status: "UNAVAILABLE", reason: "Reserved for family" });
    const detail = await svc.getBuilderRequestAdmin(w.ops, req.id);
    expect(detail.diff[0]).toMatchObject({ from: "AVAILABLE", to: "UNAVAILABLE" });

    await expect(svc.reviewBuilderRequest(w.ops, req.id, { decision: "APPROVE" })).resolves.toMatchObject({ status: "APPROVED" });
    const after = await db.unit.findUniqueOrThrow({ where: { id: unit.id } });
    expect(after.status).toBe("UNAVAILABLE");
    expect(await db.inventoryEvent.count({ where: { unitId: unit.id, toStatus: "UNAVAILABLE", actorId: w.ops.userId } })).toBe(1);
    expect(await db.auditLog.count({ where: { resourceId: req.id, action: "builder.request.approve", actorId: w.ops.userId } })).toBe(1);
    expect(await db.auditLog.count({ where: { resourceId: unit.id, action: "inventory.unit.status" } })).toBe(1);
    expect(await db.notification.count({ where: { userId: builder.userId, dedupeKey: `builder-request:${req.id}:APPROVED` } })).toBe(1);
    await expect(svc.reviewBuilderRequest(w.superAdmin, req.id, { decision: "APPROVE" })).rejects.toMatchObject({ status: 409 });
  });

  it("applies a unit price change and records price history", async () => {
    const unit = await newUnit(db, w.project.id, 40_000_000n);
    const req = await svc.submitInventoryRequest(builder, w.project.id, { kind: "UNIT_PRICE", unitId: unit.id, pricePaise: 45_000_000, reason: "New price list" });
    await svc.reviewBuilderRequest(w.ops, req.id, { decision: "APPROVE" });
    expect(Number((await db.unit.findUniqueOrThrow({ where: { id: unit.id } })).pricePaise)).toBe(45_000_000);
    expect(await db.priceHistory.count({ where: { unitId: unit.id } })).toBe(1);
  });

  it("fails safely when the unit changed after the request, leaving it pending", async () => {
    const unit = await newUnit(db, w.project.id);
    const req = await svc.submitInventoryRequest(builder, w.project.id, { kind: "INVENTORY_STATUS", unitId: unit.id, status: "UNAVAILABLE", reason: "Hold back" });
    await db.unit.update({ where: { id: unit.id }, data: { version: { increment: 1 } } });
    const detail = await svc.getBuilderRequestAdmin(w.ops, req.id);
    expect(detail.stale).toBeTruthy();
    await expect(svc.reviewBuilderRequest(w.ops, req.id, { decision: "APPROVE" })).rejects.toMatchObject({ status: 409 });
    expect((await db.unit.findUniqueOrThrow({ where: { id: unit.id } })).status).toBe("AVAILABLE");
    const stored = await db.builderChangeRequest.findUniqueOrThrow({ where: { id: req.id } });
    expect(stored).toMatchObject({ status: "PENDING", reviewedById: null });
    expect(await db.auditLog.count({ where: { resourceId: req.id, action: "builder.request.apply_failed" } })).toBe(1);
  });

  it("applies a project update to the draft only, leaving the published snapshot untouched", async () => {
    const req = await svc.submitProjectUpdate(builder, w.project.id, {
      changes: { tagline: "A calmer address", amenities: ["Clubhouse", "Pool"], configurations: [{ label: "2 bhk", priceMinPaise: 52_000_000, priceMaxPaise: 62_000_000 }] },
      reason: "Launch refresh",
    });
    await expect(svc.submitProjectUpdate(builder, w.project.id, { changes: { tagline: "again" } })).rejects.toMatchObject({ status: 409 });
    const diff = (await svc.getBuilderRequestAdmin(w.ops, req.id)).diff;
    expect(diff.find((d) => d.label === "Tagline")).toMatchObject({ from: "Old tagline", to: "A calmer address" });

    await svc.reviewBuilderRequest(w.ops, req.id, { decision: "APPROVE" });
    const project = await db.project.findUniqueOrThrow({ where: { id: w.project.id }, include: { publishedVersion: true } });
    const draft = project.draft as { tagline: string; amenities: string[]; configurations: { priceMinPaise: number; label: string }[] };
    expect(draft.tagline).toBe("A calmer address");
    expect(draft.amenities).toEqual(["Clubhouse", "Pool"]);
    expect(draft.configurations[0]).toMatchObject({ label: "2 BHK", priceMinPaise: 52_000_000 });
    expect((project.publishedVersion!.snapshot as { tagline: string }).tagline).not.toBe("A calmer address");
    expect(await db.auditLog.count({ where: { resourceId: w.project.id, action: "project.draft.save", actorId: w.ops.userId } })).toBe(1);
  });

  it("applies a commission milestone atomically and requires finance authority", async () => {
    const lead = await newLead(db, null, "ms");
    const booking = await db.booking.create({ data: { reference: `${PREFIX}-MS`, leadId: lead.id, projectId: w.project.id, status: "BUILDER_CONFIRMED", agreedPricePaise: 1_000_000_00n } });
    await expect(svc.submitMilestone(builder, booking.id, { milestone: "AGREEMENT_SIGNED", occurredOn: "2999-01-01" })).rejects.toMatchObject({ status: 422 });
    const req = await svc.submitMilestone(builder, booking.id, { milestone: "AGREEMENT_SIGNED", occurredOn: "2026-12-01", note: "Signed at office" });
    await expect(svc.submitMilestone(builder, booking.id, { milestone: "AGREEMENT_SIGNED", occurredOn: "2026-12-01" })).rejects.toMatchObject({ status: 409 });

    await expect(svc.reviewBuilderRequest(w.ops, req.id, { decision: "APPROVE" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(svc.getBuilderRequestAdmin(w.exec, req.id)).rejects.toBeInstanceOf(ForbiddenError);
    await svc.reviewBuilderRequest(w.finance, req.id, { decision: "APPROVE" });
    expect(await db.bookingEvent.count({ where: { bookingId: booking.id, kind: "builder_milestone" } })).toBe(1);
    await expect(svc.submitMilestone(builder, booking.id, { milestone: "AGREEMENT_SIGNED", occurredOn: "2026-12-02" })).rejects.toMatchObject({ status: 409 });
  });
});

describe("review rules", () => {
  it("shows the rejection reason to the builder and requires one", async () => {
    const unit = await newUnit(db, w.project.id);
    const req = await svc.submitInventoryRequest(builder, w.project.id, { kind: "INVENTORY_STATUS", unitId: unit.id, status: "HOLD", reason: "Walk-in buyer" });
    await expect(svc.reviewBuilderRequest(w.ops, req.id, { decision: "REJECT" })).rejects.toMatchObject({ name: "ZodError" });
    await svc.reviewBuilderRequest(w.ops, req.id, { decision: "REJECT", note: "Holds must come through the booking flow" });
    const mine = (await svc.listBuilderRequests(builder)).find((r) => r.id === req.id)!;
    expect(mine).toMatchObject({ status: "REJECTED", reviewNote: "Holds must come through the booking flow" });
    expect((await db.unit.findUniqueOrThrow({ where: { id: unit.id } })).status).toBe("AVAILABLE");
    expect((await svc.builderDashboard(builder)).rejectedRequests.map((r) => r.id)).toContain(req.id);
  });

  it("blocks self-review and reviewers without the right permission", async () => {
    const dual = await createUser(db, "rv-dual", [
      { role: "BUILDER_USER", orgId: w.builder.organizationId },
      { role: "OPERATIONS_ADMIN", orgId: w.org.id },
    ]);
    const asBuilder = builderActor(dual.id, w.builder.organizationId);
    const asStaff = staff(dual.id, "OPERATIONS_ADMIN");
    const unit = await newUnit(db, w.project.id);
    const req = await svc.submitInventoryRequest(asBuilder, w.project.id, { kind: "INVENTORY_STATUS", unitId: unit.id, status: "UNAVAILABLE", reason: "Self test" });
    await expect(svc.reviewBuilderRequest(asStaff, req.id, { decision: "APPROVE" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(svc.reviewBuilderRequest(asStaff, req.id, { decision: "REJECT", note: "not allowed" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await svc.getBuilderRequestAdmin(asStaff, req.id)).isOwnRequest).toBe(true);
    await expect(svc.reviewBuilderRequest(w.finance, req.id, { decision: "APPROVE" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(svc.reviewBuilderRequest(builder, req.id, { decision: "APPROVE" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await db.builderChangeRequest.findUniqueOrThrow({ where: { id: req.id } })).status).toBe("PENDING");
  });

  it("filters the staff list by what the reviewer may see", async () => {
    const forOps = await svc.listBuilderRequestsAdmin(w.ops, { status: "PENDING" });
    expect(forOps.kinds).not.toContain("COMMISSION_MILESTONE");
    expect(forOps.items.every((r) => r.kind !== "COMMISSION_MILESTONE")).toBe(true);
    const forFinance = await svc.listBuilderRequestsAdmin(w.finance, {});
    expect(forFinance.kinds).toEqual(["COMMISSION_MILESTONE"]);
    await expect(svc.listBuilderRequestsAdmin(w.exec, {})).rejects.toBeInstanceOf(ForbiddenError);
    expect((await svc.listBuilderRequestsAdmin(w.superAdmin, { builderId: w.builder.id })).items.length).toBeGreaterThan(0);
  });
});
