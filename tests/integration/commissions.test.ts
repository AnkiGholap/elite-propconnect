import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ForbiddenError } from "@/server/permissions";
import { createPartner, finalCleanup, newLead, newUnit, world } from "./helpers/finance-fixtures";
import { loadDb } from "./helpers/partner-fixtures";

type Db = Awaited<ReturnType<typeof loadDb>>;
let db: Db;
let bookings: typeof import("@/server/services/bookings");
let comm: typeof import("@/server/services/commissions");
let w: Awaited<ReturnType<typeof world>>;
let a: Awaited<ReturnType<typeof createPartner>>;
let b: Awaited<ReturnType<typeof createPartner>>;
let ruleId: string;
let version1: string;

beforeAll(async () => {
  db = await loadDb();
  bookings = await import("@/server/services/bookings");
  comm = await import("@/server/services/commissions");
  w = await world(db);
  a = await createPartner(db, "cm-a");
  b = await createPartner(db, "cm-b");
});

afterAll(async () => {
  await finalCleanup(db);
  await db.$disconnect();
});

async function confirmedBooking(partner: typeof a, price: bigint | null, tag: string) {
  const unit = await newUnit(db, w.project.id, price);
  const lead = await newLead(db, partner.profile.id, tag);
  const { id } = await bookings.requestPartnerBooking(partner.actor, { leadId: lead.id, unitId: unit.id });
  await bookings.actOnBookingStaff(w.ops, id, { action: "confirm", confirmationReference: `BLD-${tag}` });
  return { id, unit, lead };
}

describe("rule governance", () => {
  it("creates rules disabled and blocks enabling before a different approver signs off", async () => {
    const created = await comm.createRule(w.ops, { projectId: w.project.id, name: `${w.project.id.slice(-4)} standard`, rateBps: 200, trigger: "BOOKING" });
    ruleId = created.ruleId;
    version1 = created.versionId;
    const rule = await db.commissionRule.findUniqueOrThrow({ where: { id: ruleId } });
    expect(rule.enabled).toBe(false);

    await expect(comm.actOnRule(w.ops, ruleId, { action: "enable" })).rejects.toMatchObject({ status: 409 });
    await expect(comm.actOnRule(w.ops, ruleId, { action: "approve_version", versionId: version1 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(comm.actOnRule(w.finance, ruleId, { action: "approve_version", versionId: version1 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(comm.actOnRule(a.actor, ruleId, { action: "enable" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("produces no claim while the rule is disabled", async () => {
    const { id } = await confirmedBooking(a, 5_000_000_00n, "norule");
    expect(await db.commissionClaim.count({ where: { bookingId: id } })).toBe(0);
    const ev = await db.bookingEvent.findFirst({ where: { bookingId: id, kind: "internal_claim_skipped" } });
    expect(ev?.note).toBe("no_rule");
  });

  it("approves with a second approver, then enables", async () => {
    await comm.actOnRule(w.superAdmin, ruleId, { action: "approve_version", versionId: version1 });
    expect((await db.commissionRuleVersion.findUniqueOrThrow({ where: { id: version1 } })).approvedById).toBe(w.superAdmin.userId);
    await expect(comm.actOnRule(w.superAdmin, ruleId, { action: "approve_version", versionId: version1 })).rejects.toMatchObject({ status: 409 });
    await comm.actOnRule(w.ops, ruleId, { action: "enable" });
    expect((await db.commissionRule.findUniqueOrThrow({ where: { id: ruleId } })).enabled).toBe(true);
  });
});

describe("claims", () => {
  let claimId: string;
  let bookingId: string;

  it("creates a claim on confirmation with a calculation snapshot", async () => {
    const { id } = await confirmedBooking(a, 12_345_678_91n, "claim1");
    bookingId = id;
    const claim = await db.commissionClaim.findFirstOrThrow({ where: { bookingId: id } });
    claimId = claim.id;
    expect(claim.status).toBe("DRAFT");
    expect(claim.partnerId).toBe(a.profile.id);
    expect(claim.amountPaise).toBe((12_345_678_91n * 200n + 5000n) / 10_000n);
    expect(claim.snapshot).toMatchObject({ basisPaise: "1234567891", rateBps: 200, trigger: "BOOKING", ruleVersionId: version1 });
  });

  it("keeps existing claims unchanged when the rule changes later", async () => {
    const before = await db.commissionClaim.findUniqueOrThrow({ where: { id: claimId } });
    const v2 = await comm.actOnRule(w.ops, ruleId, { action: "add_version", rateBps: 450, trigger: "BOOKING" });
    await comm.actOnRule(w.superAdmin, ruleId, { action: "approve_version", versionId: (v2 as { versionId: string }).versionId });
    const after = await db.commissionClaim.findUniqueOrThrow({ where: { id: claimId } });
    expect(after.amountPaise).toBe(before.amountPaise);
    expect(after.snapshot).toEqual(before.snapshot);
    expect(after.ruleVersionId).toBe(version1);
    const v1 = await db.commissionRuleVersion.findUniqueOrThrow({ where: { id: version1 } });
    expect(v1.rateBps).toBe(200);

    const { id } = await confirmedBooking(b, 1_000_000_00n, "claim2");
    const newer = await db.commissionClaim.findFirstOrThrow({ where: { bookingId: id } });
    expect(newer.amountPaise).toBe(4_500_000n);
    expect(newer.ruleVersionId).toBe((v2 as { versionId: string }).versionId);
  });

  it("skips claims for leads without a partner owner or without a price", async () => {
    const unit = await newUnit(db, w.project.id, 9_000_000_00n);
    const lead = await newLead(db, null, "direct");
    const { id } = await bookings.requestBookingStaff(w.ops, { leadId: lead.id, unitId: unit.id });
    await bookings.actOnBookingStaff(w.ops, id, { action: "confirm", confirmationReference: "BLD-DIRECT" });
    expect(await db.commissionClaim.count({ where: { bookingId: id } })).toBe(0);

    const noPrice = await confirmedBooking(a, null, "noprice");
    expect(await db.commissionClaim.count({ where: { bookingId: noPrice.id } })).toBe(0);
  });

  it("stops producing claims once the rule is disabled", async () => {
    await comm.actOnRule(w.ops, ruleId, { action: "disable" });
    const { id } = await confirmedBooking(a, 2_000_000_00n, "disabled");
    expect(await db.commissionClaim.count({ where: { bookingId: id } })).toBe(0);
    await comm.actOnRule(w.ops, ruleId, { action: "enable" });
  });

  it("keeps partners out of each other's claims", async () => {
    expect((await comm.getPartnerClaim(a.actor, claimId)).id).toBe(claimId);
    await expect(comm.getPartnerClaim(b.actor, claimId)).rejects.toMatchObject({ status: 404 });
    await expect(comm.submitPartnerClaim(b.actor, claimId)).rejects.toMatchObject({ status: 404 });
    expect((await comm.listPartnerClaims(b.actor)).map((c) => c.id)).not.toContain(claimId);
    const draft = await createPartner(db, "cm-draft", "DRAFT");
    await expect(comm.listPartnerClaims(draft.actor)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("enforces the submit, approve, invoice, payout lifecycle with segregation of duties", async () => {
    await expect(comm.actOnClaimStaff(w.finance, claimId, { action: "approve" })).rejects.toMatchObject({ status: 409 });
    await comm.submitPartnerClaim(a.actor, claimId);
    await expect(comm.submitPartnerClaim(a.actor, claimId)).rejects.toMatchObject({ status: 409 });

    await expect(comm.actOnClaimStaff(w.ops, claimId, { action: "approve" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(comm.actOnClaimStaff(a.actor, claimId, { action: "approve" })).rejects.toBeInstanceOf(ForbiddenError);
    await comm.actOnClaimStaff(w.finance, claimId, { action: "approve" });
    await expect(comm.actOnClaimStaff(w.finance, claimId, { action: "approve" })).rejects.toMatchObject({ status: 409 });

    await expect(comm.recordPayout(w.finance, { claimId, amountPaise: 100, reference: "UTR-1", paidAt: new Date().toISOString() })).rejects.toMatchObject({ status: 409 });
    await comm.actOnClaimStaff(w.finance, claimId, { action: "invoice", number: "INV-1" });
    const invoice = await db.invoiceRecord.findFirstOrThrow({ where: { claimId } });
    expect(invoice.taxPaise).toBe(0n);

    const claim = await db.commissionClaim.findUniqueOrThrow({ where: { id: claimId } });
    await comm.actOnClaimStaff(w.finance, claimId, { action: "adjust", deltaPaise: -1000, note: "Rounding concession agreed" });
    const net = Number(claim.amountPaise) - 1000;
    await expect(comm.recordPayout(w.finance, { claimId, amountPaise: net + 1, reference: "UTR-X", paidAt: new Date().toISOString() })).rejects.toMatchObject({ status: 422 });
    expect(await comm.recordPayout(w.finance, { claimId, amountPaise: 1000, reference: "UTR-2", paidAt: new Date().toISOString() })).toMatchObject({ status: "INVOICED" });
    expect(await comm.recordPayout(w.finance, { claimId, amountPaise: net - 1000, reference: "UTR-3", paidAt: new Date().toISOString() })).toMatchObject({ status: "PAID" });
    const events = await db.commissionEvent.findMany({ where: { claimId } });
    expect(events.some((e) => e.kind === "adjustment" && e.deltaPaise === -1000n)).toBe(true);
    expect((await comm.getPartnerClaim(a.actor, claimId)).netPaise).toBe(net);
    await expect(comm.recordPayout(w.finance, { claimId, amountPaise: 1, reference: "UTR-4", paidAt: new Date().toISOString() })).rejects.toMatchObject({ status: 409 });
    expect(bookingId).toBeTruthy();
  });

  it("stops a submitter from approving their own claim", async () => {
    const { id } = await confirmedBooking(a, 3_000_000_00n, "selfapprove");
    const claim = await db.commissionClaim.findFirstOrThrow({ where: { bookingId: id } });
    await comm.actOnClaimStaff(w.superAdmin, claim.id, { action: "submit" });
    await expect(comm.actOnClaimStaff(w.superAdmin, claim.id, { action: "approve" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(comm.actOnClaimStaff(w.superAdmin, claim.id, { action: "reject", reason: "self review" })).rejects.toBeInstanceOf(ForbiddenError);
    await comm.actOnClaimStaff(w.finance, claim.id, { action: "approve" });
    expect((await db.commissionClaim.findUniqueOrThrow({ where: { id: claim.id } })).status).toBe("APPROVED");
  });

  it("reverses claims by appending a negative event and never edits the amount", async () => {
    const { id } = await confirmedBooking(a, 4_000_000_00n, "reverse");
    const claim = await db.commissionClaim.findFirstOrThrow({ where: { bookingId: id } });
    await comm.submitPartnerClaim(a.actor, claim.id);
    await comm.actOnClaimStaff(w.finance, claim.id, { action: "approve" });
    await comm.actOnClaimStaff(w.finance, claim.id, { action: "reverse", reason: "Builder withdrew the incentive" });
    const after = await db.commissionClaim.findUniqueOrThrow({ where: { id: claim.id } });
    expect(after.status).toBe("REVERSED");
    expect(after.amountPaise).toBe(claim.amountPaise);
    expect((await comm.getClaimStaff(w.finance, claim.id)).netPaise).toBe(0);
  });

  it("closes open claims when a confirmed booking is cancelled", async () => {
    const { id } = await confirmedBooking(b, 6_000_000_00n, "cancelconf");
    const claim = await db.commissionClaim.findFirstOrThrow({ where: { bookingId: id } });
    await bookings.actOnBookingStaff(w.ops, id, { action: "cancel", reason: "Customer withdrew" });
    expect((await db.commissionClaim.findUniqueOrThrow({ where: { id: claim.id } })).status).toBe("REJECTED");
    expect((await db.booking.findUniqueOrThrow({ where: { id } })).status).toBe("CANCELLED");
  });

  it("limits claim reads to finance and owners", async () => {
    await expect(comm.getClaimStaff(w.exec, claimId)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await comm.getClaimStaff(w.finance, claimId)).partnerName).toContain("Realty");
  });
});
