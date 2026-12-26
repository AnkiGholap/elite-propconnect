import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ForbiddenError } from "@/server/permissions";
import { createPartner, finalCleanup, newLead, newUnit, world, type Actor } from "./helpers/finance-fixtures";
import { loadDb } from "./helpers/partner-fixtures";

type Db = Awaited<ReturnType<typeof loadDb>>;
let db: Db;
let svc: typeof import("@/server/services/bookings");
let w: Awaited<ReturnType<typeof world>>;
let a: Awaited<ReturnType<typeof createPartner>>;
let b: Awaited<ReturnType<typeof createPartner>>;

beforeAll(async () => {
  db = await loadDb();
  svc = await import("@/server/services/bookings");
  w = await world(db);
  a = await createPartner(db, "bk-a");
  b = await createPartner(db, "bk-b");
});

afterAll(async () => {
  await finalCleanup(db);
  await db.$disconnect();
});

const pdf = () => Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF");

describe("holds", () => {
  it("lets exactly one of two concurrent requests hold the same unit", async () => {
    const unit = await newUnit(db, w.project.id);
    const l1 = await newLead(db, a.profile.id, "race1");
    const l2 = await newLead(db, b.profile.id, "race2");
    const results = await Promise.allSettled([
      svc.requestPartnerBooking(a.actor, { leadId: l1.id, unitId: unit.id }),
      svc.requestPartnerBooking(b.actor, { leadId: l2.id, unitId: unit.id }),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0]!.reason).toMatchObject({ status: 409 });
    expect((await db.unit.findUniqueOrThrow({ where: { id: unit.id } })).status).toBe("HOLD");
    expect(await db.booking.count({ where: { unitId: unit.id, status: "HELD" } })).toBe(1);
    expect(await db.inventoryEvent.count({ where: { unitId: unit.id, toStatus: "HOLD" } })).toBe(1);
  });

  it("blocks unapproved partners and foreign leads", async () => {
    const draft = await createPartner(db, "bk-draft", "DRAFT");
    const unit = await newUnit(db, w.project.id);
    const lead = await newLead(db, draft.profile.id, "draftlead");
    await expect(svc.requestPartnerBooking(draft.actor, { leadId: lead.id, unitId: unit.id })).rejects.toBeInstanceOf(ForbiddenError);
    const aLead = await newLead(db, a.profile.id, "alead");
    await expect(svc.requestPartnerBooking(b.actor, { leadId: aLead.id, unitId: unit.id })).rejects.toMatchObject({ status: 404 });
    expect((await db.unit.findUniqueOrThrow({ where: { id: unit.id } })).status).toBe("AVAILABLE");
  });

  it("refuses units that are not available", async () => {
    const unit = await newUnit(db, w.project.id);
    await db.unit.update({ where: { id: unit.id }, data: { status: "UNAVAILABLE" } });
    const lead = await newLead(db, a.profile.id, "unavail");
    await expect(svc.requestPartnerBooking(a.actor, { leadId: lead.id, unitId: unit.id })).rejects.toMatchObject({ status: 409 });
  });

  it("expires overdue holds and releases the unit", async () => {
    const unit = await newUnit(db, w.project.id);
    const lead = await newLead(db, a.profile.id, "expire");
    const { id } = await svc.requestPartnerBooking(a.actor, { leadId: lead.id, unitId: unit.id });
    const held = await db.booking.findUniqueOrThrow({ where: { id } });
    expect(held.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 47 * 3_600_000);
    await db.booking.update({ where: { id }, data: { holdExpiresAt: new Date(Date.now() - 60_000) } });
    const out = await svc.expireHolds(new Date());
    expect(out.expired).toBeGreaterThanOrEqual(1);
    expect((await db.booking.findUniqueOrThrow({ where: { id } })).status).toBe("EXPIRED");
    expect((await db.unit.findUniqueOrThrow({ where: { id: unit.id } })).status).toBe("AVAILABLE");
    expect(await db.inventoryEvent.count({ where: { unitId: unit.id, toStatus: "AVAILABLE" } })).toBe(1);
    expect((await svc.expireHolds(new Date())).expired).toBe(0);
    const again = await newLead(db, b.profile.id, "reheld");
    await expect(svc.requestPartnerBooking(b.actor, { leadId: again.id, unitId: unit.id })).resolves.toHaveProperty("id");
  });

  it("does not let a hold that already lapsed be confirmed", async () => {
    const unit = await newUnit(db, w.project.id);
    const lead = await newLead(db, a.profile.id, "lapsed");
    const { id } = await svc.requestPartnerBooking(a.actor, { leadId: lead.id, unitId: unit.id });
    await db.booking.update({ where: { id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    await expect(svc.actOnBookingStaff(w.ops, id, { action: "confirm", confirmationReference: "BLD-LAPSED" })).rejects.toMatchObject({ status: 409 });
  });
});

describe("confirmation and cancellation", () => {
  it("confirms manually: booking confirmed, unit BOOKED, lead BOOKED", async () => {
    const unit = await newUnit(db, w.project.id);
    const lead = await newLead(db, a.profile.id, "confirm");
    const { id } = await svc.requestPartnerBooking(a.actor, { leadId: lead.id, unitId: unit.id });

    await expect(svc.actOnBookingStaff(w.exec, id, { action: "confirm", confirmationReference: "BLD-001" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(svc.actOnBookingStaff(a.actor, id, { action: "confirm", confirmationReference: "BLD-001" })).rejects.toBeInstanceOf(ForbiddenError);

    await expect(svc.actOnBookingStaff(w.ops, id, { action: "confirm", confirmationReference: "BLD-001" })).resolves.toMatchObject({ status: "BUILDER_CONFIRMED" });
    const booking = await db.booking.findUniqueOrThrow({ where: { id } });
    expect(booking.status).toBe("BUILDER_CONFIRMED");
    expect(booking.holdExpiresAt).toBeNull();
    expect(booking.confirmedById).toBe(w.ops.userId);
    expect((await db.unit.findUniqueOrThrow({ where: { id: unit.id } })).status).toBe("BOOKED");
    expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("BOOKED");
    expect((await svc.getBookingStaff(w.ops, id)).builderReference).toBe("BLD-001");
    await expect(svc.actOnBookingStaff(w.ops, id, { action: "confirm", confirmationReference: "BLD-002" })).rejects.toMatchObject({ status: 409 });
  });

  it("rejects and cancels, releasing the unit each time", async () => {
    const u1 = await newUnit(db, w.project.id);
    const l1 = await newLead(db, a.profile.id, "reject");
    const r = await svc.requestPartnerBooking(a.actor, { leadId: l1.id, unitId: u1.id });
    await svc.actOnBookingStaff(w.ops, r.id, { action: "reject", reason: "Builder declined" });
    expect((await db.booking.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("REJECTED");
    expect((await db.unit.findUniqueOrThrow({ where: { id: u1.id } })).status).toBe("AVAILABLE");

    const u2 = await newUnit(db, w.project.id);
    const l2 = await newLead(db, a.profile.id, "cancel");
    const c = await svc.requestPartnerBooking(a.actor, { leadId: l2.id, unitId: u2.id });
    await expect(svc.cancelPartnerBooking(b.actor, c.id, { action: "cancel", reason: "not mine" })).rejects.toMatchObject({ status: 404 });
    await svc.cancelPartnerBooking(a.actor, c.id, { action: "cancel", reason: "Customer changed mind" });
    expect((await db.unit.findUniqueOrThrow({ where: { id: u2.id } })).status).toBe("AVAILABLE");
    await expect(svc.cancelPartnerBooking(a.actor, c.id, { action: "cancel", reason: "again please" })).rejects.toMatchObject({ status: 409 });
  });
});

describe("isolation, documents and stale data", () => {
  it("hides one partner's bookings from another with 404", async () => {
    const unit = await newUnit(db, w.project.id);
    const lead = await newLead(db, a.profile.id, "iso");
    const { id } = await svc.requestPartnerBooking(a.actor, { leadId: lead.id, unitId: unit.id });
    expect((await svc.getPartnerBooking(a.actor, id)).id).toBe(id);
    await expect(svc.getPartnerBooking(b.actor, id)).rejects.toMatchObject({ status: 404 });
    expect((await svc.listPartnerBookings(b.actor)).map((x) => x.id)).not.toContain(id);
  });

  it("stores documents privately, validates type, and scopes reads", async () => {
    const unit = await newUnit(db, w.project.id);
    const lead = await newLead(db, a.profile.id, "docs");
    const { id } = await svc.requestPartnerBooking(a.actor, { leadId: lead.id, unitId: unit.id });
    const doc = await svc.addBookingDocument(a.actor, "partner", id, { bytes: pdf(), declaredMime: "application/pdf", title: "Token receipt" });
    const stored = await db.bookingDocument.findUniqueOrThrow({ where: { id: doc.id } });
    expect(stored.storageKey.startsWith("private/")).toBe(true);
    await expect(svc.addBookingDocument(a.actor, "partner", id, { bytes: Buffer.from("MZ not a pdf"), declaredMime: "application/pdf", title: "Bad" })).rejects.toMatchObject({ status: 422 });
    const file = await svc.readBookingDocument(a.actor, "partner", id, doc.id);
    expect(file.mime).toBe("application/pdf");
    await expect(svc.readBookingDocument(b.actor, "partner", id, doc.id)).rejects.toMatchObject({ status: 404 });
    await expect(svc.addBookingDocument(b.actor, "partner", id, { bytes: pdf(), declaredMime: "application/pdf", title: "Intruder" })).rejects.toMatchObject({ status: 404 });
    expect((await svc.readBookingDocument(w.ops, "staff", id, doc.id)).title).toBe("Token receipt");
  });

  it("marks stale availability as unconfirmed using the configurable threshold", async () => {
    const unit = await newUnit(db, w.project.id);
    const fresh = await svc.listBookableUnits(a.actor, w.project.id);
    expect(fresh.units.find((u) => u.id === unit.id)?.unconfirmed).toBe(false);
    await db.unit.update({ where: { id: unit.id }, data: { statusUpdatedAt: new Date(Date.now() - 80 * 3_600_000) } });
    const stale = await svc.listBookableUnits(a.actor, w.project.id);
    expect(stale.units.find((u) => u.id === unit.id)?.unconfirmed).toBe(true);
    expect(stale.staleHours).toBe(72);
  });
});

export type { Actor };
