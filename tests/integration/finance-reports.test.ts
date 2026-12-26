import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ForbiddenError } from "@/server/permissions";
import { createPartner, finalCleanup, newLead, newUnit, staff, world } from "./helpers/finance-fixtures";
import { loadDb } from "./helpers/partner-fixtures";

type Db = Awaited<ReturnType<typeof loadDb>>;
let db: Db;
let bookings: typeof import("@/server/services/bookings");
let comm: typeof import("@/server/services/commissions");
let reports: typeof import("@/server/services/finance-reports");
let w: Awaited<ReturnType<typeof world>>;
let a: Awaited<ReturnType<typeof createPartner>>;

beforeAll(async () => {
  db = await loadDb();
  bookings = await import("@/server/services/bookings");
  comm = await import("@/server/services/commissions");
  reports = await import("@/server/services/finance-reports");
  w = await world(db);
  a = await createPartner(db, "fr-a");
  const rule = await comm.createRule(w.ops, { projectId: w.project.id, name: "Report rule", rateBps: 250, trigger: "BOOKING" });
  await comm.actOnRule(w.superAdmin, rule.ruleId, { action: "approve_version", versionId: rule.versionId });
  await comm.actOnRule(w.ops, rule.ruleId, { action: "enable" });
});

afterAll(async () => {
  await finalCleanup(db);
  await db.$disconnect();
});

describe("reports", () => {
  it("is limited to report and finance readers", async () => {
    await expect(reports.getReport(w.exec, {})).rejects.toBeInstanceOf(ForbiddenError);
    await expect(reports.getReport(a.actor, {})).rejects.toBeInstanceOf(ForbiddenError);
    await expect(reports.exportReportCsv(w.exec, {})).rejects.toBeInstanceOf(ForbiddenError);
    await expect(reports.getReport(null, {})).rejects.toMatchObject({ status: 401 });
  });

  it("returns honest zeros for an empty slice", async () => {
    const r = await reports.getReport(w.finance, { projectId: "nothing-here", from: "2020-01-01", to: "2020-01-31" });
    expect(r.funnel.total).toBe(0);
    expect(r.funnel.stages.every((s) => s.count === 0 && s.pctOfTotal === null)).toBe(true);
    expect(r.visits.completionRate).toBeNull();
    expect(r.bookings.confirmationRate).toBeNull();
    expect(r.bookings.grossPipelinePaise).toBe(0);
    expect(r.commission?.payablePaise).toBe(0);
    expect(Number.isNaN(r.sla.total)).toBe(false);
    expect(new Date(r.lastRefreshed).getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(r.definitions.length).toBeGreaterThan(3);
  });

  it("keeps pipeline, confirmed value and payable commission separate", async () => {
    const heldUnit = await newUnit(db, w.project.id, 2_000_000_00n);
    const heldLead = await newLead(db, a.profile.id, "rep-held");
    await bookings.requestPartnerBooking(a.actor, { leadId: heldLead.id, unitId: heldUnit.id });

    const unit = await newUnit(db, w.project.id, 4_000_000_00n);
    const lead = await newLead(db, a.profile.id, "rep-conf");
    const { id } = await bookings.requestPartnerBooking(a.actor, { leadId: lead.id, unitId: unit.id });
    await bookings.actOnBookingStaff(w.ops, id, { action: "confirm", confirmationReference: "BLD-REP" });
    const claim = await db.commissionClaim.findFirstOrThrow({ where: { bookingId: id } });
    await comm.submitPartnerClaim(a.actor, claim.id);
    await comm.actOnClaimStaff(w.finance, claim.id, { action: "approve" });

    const r = await reports.getReport(w.finance, { projectId: w.project.id, partnerId: a.profile.id });
    expect(r.bookings.grossPipelinePaise).toBe(2_000_000_00);
    expect(r.bookings.confirmedValuePaise).toBe(4_000_000_00);
    expect(r.bookings.counts.HELD!.count).toBe(1);
    expect(r.bookings.confirmationRate).toBe(100);
    expect(r.commission?.payablePaise).toBe(Number(4_000_000_00n * 250n / 10_000n));
    expect(r.commission?.byStatus.APPROVED!.count).toBe(1);
    const byPartner = await reports.getReport(w.finance, { partnerId: a.profile.id });
    expect(byPartner.funnel.total).toBe(2);
    expect(byPartner.funnel.stages.find((s) => s.stage === "BOOKED")!.count).toBe(1);
    expect(byPartner.funnel.stages.find((s) => s.stage === "NEGOTIATION")!.count).toBe(1);

    const salesManager = staff(w.exec.userId, "SALES_MANAGER");
    const noFinance = await reports.getReport(salesManager, { partnerId: a.profile.id });
    expect(noFinance.commission).toBeNull();
  });

  it("exports an escaped, audited CSV", async () => {
    const csv = await reports.exportReportCsv(w.finance, { projectId: w.project.id });
    expect(csv.split("\r\n")[0]).toBe("section,metric,value");
    expect(csv).toContain("Gross pipeline value INR");
    expect(await db.auditLog.count({ where: { action: "report.export", actorId: w.finance.userId } })).toBe(1);
  });
});

describe("partner statement", () => {
  it("escapes spreadsheet formulas and only lists the partner's own claims", async () => {
    const other = await createPartner(db, "fr-b");
    const unit = await newUnit(db, w.project.id, 1_000_000_00n);
    const lead = await newLead(db, a.profile.id, "csv", "=HYPERLINK(\"http://evil.test\")");
    const { id } = await bookings.requestPartnerBooking(a.actor, { leadId: lead.id, unitId: unit.id });
    await bookings.actOnBookingStaff(w.ops, id, { action: "confirm", confirmationReference: "BLD-CSV" });

    const csv = await comm.partnerStatementCsv(a.actor);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).not.toMatch(/(^|,)"?=HYPERLINK/m);
    expect(csv.split("\r\n")[0]).toBe("claim,booking,lead,project,status,amount_inr,adjustments_inr,net_inr,paid_inr,created");

    const otherCsv = await comm.partnerStatementCsv(other.actor);
    expect(otherCsv).not.toContain("HYPERLINK");
    await expect(comm.partnerStatementCsv(w.finance)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("lists payouts only for finance readers", async () => {
    await expect(comm.listPayouts(w.exec)).rejects.toBeInstanceOf(ForbiddenError);
    const res = await comm.listPayouts(w.finance);
    expect(res.page).toBe(1);
  });
});
