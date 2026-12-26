import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { ClaimStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, can, type Actor } from "@/server/permissions";
import { rateLimit } from "@/server/security/rate-limit";
import type { RequestCtx } from "@/server/services/partners";
import { projectName } from "@/features/bookings/labels";
import { paiseToRupeeString } from "@/features/commissions/calc";
import { toSafeCsv } from "@/features/crm/csv";
import { LEAD_STATUSES } from "@/features/crm/status";
import { REPORT_DEFINITIONS, istRange, reportFiltersSchema, type ReportFilters } from "@/features/finance/filters";

/**
 * Reporting service. Every figure comes from a live query at request time; nothing is cached or estimated.
 * `report:read` unlocks pipeline reports; commission figures additionally need `finance:read`.
 * Gross pipeline value (held, unconfirmed bookings) is reported separately from confirmed value and payable commission.
 */

const CLAIM_CAP = 10_000;
const CLAIM_STATUSES: ClaimStatus[] = ["DRAFT", "SUBMITTED", "APPROVED", "REJECTED", "INVOICED", "PAID", "REVERSED"];

function authorizeReports(actor: Actor | null): asserts actor is Actor {
  if (can(actor, "report:read")) authorize(actor, "report:read");
  else authorize(actor, "finance:read");
}

const rate = (num: number, den: number) => (den === 0 ? null : Math.round((num / den) * 1000) / 10);

export async function getReport(actor: Actor | null, rawFilters: unknown = {}) {
  authorizeReports(actor);
  const f: ReportFilters = reportFiltersSchema.parse(rawFilters ?? {});
  const range = istRange(f.from, f.to);
  const createdAt = Object.keys(range).length ? { createdAt: range } : {};
  const withFinance = can(actor, "finance:read");
  const now = new Date();

  const projectScope: Prisma.ProjectWhereInput = f.builderId ? { builderId: f.builderId } : {};
  const leadAttrs: Prisma.LeadWhereInput = { deletedAt: null, ...(f.partnerId ? { ownerPartnerId: f.partnerId } : {}), ...(f.source ? { source: f.source } : {}) };

  const leadWhere: Prisma.LeadWhereInput = {
    ...leadAttrs,
    ...createdAt,
    ...(f.projectId || f.builderId ? { interests: { some: { ...(f.projectId ? { projectId: f.projectId } : {}), project: projectScope } } } : {}),
  };
  const visitWhere: Prisma.SiteVisitWhereInput = { ...createdAt, ...(f.projectId ? { projectId: f.projectId } : {}), project: projectScope, lead: leadAttrs };
  const bookingWhere: Prisma.BookingWhereInput = { ...createdAt, ...(f.projectId ? { projectId: f.projectId } : {}), project: projectScope, lead: leadAttrs };
  const claimWhere: Prisma.CommissionClaimWhereInput = {
    ...createdAt,
    ...(f.partnerId ? { partnerId: f.partnerId } : {}),
    booking: { ...(f.projectId ? { projectId: f.projectId } : {}), project: projectScope },
    lead: { ...(f.source ? { source: f.source } : {}) },
  };
  const sla = (extra: Prisma.LeadWhereInput) => db.lead.count({ where: { AND: [leadWhere, { slaDueAt: { not: null } }, extra] } });

  const [byStatus, slaMet, slaBreachedLate, slaBreachedOpen, slaPending, visitGroups, bookingGroups, claims] = await Promise.all([
    db.lead.groupBy({ by: ["status"], where: leadWhere, _count: { _all: true } }),
    sla({ firstContactedAt: { not: null, lte: db.lead.fields.slaDueAt } }),
    sla({ firstContactedAt: { gt: db.lead.fields.slaDueAt } }),
    sla({ firstContactedAt: null, slaDueAt: { lt: now } }),
    sla({ firstContactedAt: null, slaDueAt: { gte: now } }),
    db.siteVisit.groupBy({ by: ["status"], where: visitWhere, _count: { _all: true } }),
    db.booking.groupBy({ by: ["status"], where: bookingWhere, _count: { _all: true }, _sum: { agreedPricePaise: true } }),
    withFinance
      ? db.commissionClaim.findMany({ where: claimWhere, select: { status: true, amountPaise: true, events: { select: { deltaPaise: true } }, payouts: { select: { amountPaise: true } } }, take: CLAIM_CAP + 1 })
      : Promise.resolve(null),
  ]);

  const stageCounts = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0])) as Record<string, number>;
  for (const g of byStatus) stageCounts[g.status] = g._count._all;
  const totalLeads = Object.values(stageCounts).reduce((a, b) => a + b, 0);

  const visits: Record<string, number> = { REQUESTED: 0, SCHEDULED: 0, RESCHEDULED: 0, CANCELLED: 0, COMPLETED: 0, NO_SHOW: 0 };
  for (const g of visitGroups) visits[g.status] = g._count._all;

  const bookings: Record<string, { count: number; valuePaise: number }> = {};
  for (const s of ["REQUESTED", "HELD", "BUILDER_CONFIRMED", "CANCELLED", "EXPIRED", "REJECTED"]) bookings[s] = { count: 0, valuePaise: 0 };
  for (const g of bookingGroups) bookings[g.status] = { count: g._count._all, valuePaise: Number(g._sum.agreedPricePaise ?? 0n) };
  const decided = ["BUILDER_CONFIRMED", "REJECTED", "CANCELLED", "EXPIRED"].reduce((n, s) => n + bookings[s]!.count, 0);

  let commission: null | {
    truncated: boolean;
    byStatus: Record<string, { count: number; netPaise: number }>;
    payablePaise: number;
    paidPaise: number;
  } = null;
  if (claims) {
    const truncated = claims.length > CLAIM_CAP;
    const rows = truncated ? claims.slice(0, CLAIM_CAP) : claims;
    const acc = Object.fromEntries(CLAIM_STATUSES.map((s) => [s, { count: 0, net: 0n }])) as Record<string, { count: number; net: bigint }>;
    let payable = 0n;
    let paidTotal = 0n;
    for (const c of rows) {
      const net = c.amountPaise + c.events.reduce((n, e) => n + e.deltaPaise, 0n);
      const paid = c.payouts.reduce((n, p) => n + p.amountPaise, 0n);
      acc[c.status]!.count++;
      acc[c.status]!.net += net;
      paidTotal += paid;
      if (c.status === "APPROVED" || c.status === "INVOICED") payable += net - paid;
    }
    commission = {
      truncated,
      byStatus: Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, { count: v.count, netPaise: Number(v.net) }])),
      payablePaise: Number(payable),
      paidPaise: Number(paidTotal),
    };
  }

  return {
    lastRefreshed: now.toISOString(),
    filters: f,
    funnel: { total: totalLeads, stages: LEAD_STATUSES.map((s) => ({ stage: s, count: stageCounts[s]!, pctOfTotal: rate(stageCounts[s]!, totalLeads) })) },
    sla: { met: slaMet, breached: slaBreachedLate + slaBreachedOpen, pending: slaPending, total: slaMet + slaBreachedLate + slaBreachedOpen + slaPending, metRate: rate(slaMet, slaMet + slaBreachedLate + slaBreachedOpen) },
    visits: { counts: visits, completionRate: rate(visits.COMPLETED!, visits.COMPLETED! + visits.NO_SHOW!) },
    bookings: {
      counts: bookings,
      confirmationRate: rate(bookings.BUILDER_CONFIRMED!.count, decided),
      grossPipelinePaise: bookings.HELD!.valuePaise,
      confirmedValuePaise: bookings.BUILDER_CONFIRMED!.valuePaise,
    },
    commission,
    definitions: REPORT_DEFINITIONS,
  };
}
export type ReportView = Awaited<ReturnType<typeof getReport>>;

export async function reportFilterOptions(actor: Actor | null) {
  authorizeReports(actor);
  const [projects, builders, partners] = await Promise.all([
    db.project.findMany({ where: { deletedAt: null }, select: { id: true, draft: true, builderId: true }, orderBy: { updatedAt: "desc" }, take: 300 }),
    db.builderProfile.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" }, take: 300 }),
    db.partnerProfile.findMany({ where: { status: "APPROVED" }, select: { id: true, companyName: true }, orderBy: { companyName: "asc" }, take: 500 }),
  ]);
  return {
    projects: projects.map((p) => ({ id: p.id, name: projectName(p.draft), builderId: p.builderId })),
    builders,
    partners: partners.map((p) => ({ id: p.id, name: p.companyName })),
  };
}

export async function exportReportCsv(actor: Actor | null, rawFilters: unknown, ctx: RequestCtx = {}) {
  authorizeReports(actor);
  await rateLimit(`report-export:${actor.userId}`, 20, 3600);
  const r = await getReport(actor, rawFilters);
  const rows: { section: string; metric: string; value: string | number | null }[] = [];
  const add = (section: string, metric: string, value: string | number | null) => rows.push({ section, metric, value });
  add("Report", "Last refreshed (UTC)", r.lastRefreshed);
  for (const [k, v] of Object.entries(r.filters)) add("Filters", k, v as string);
  for (const s of r.funnel.stages) add("Lead funnel (current stage)", s.stage, s.count);
  add("Lead funnel (current stage)", "TOTAL", r.funnel.total);
  add("Assignment SLA", "met", r.sla.met);
  add("Assignment SLA", "breached", r.sla.breached);
  add("Assignment SLA", "pending", r.sla.pending);
  add("Assignment SLA", "met rate %", r.sla.metRate);
  for (const [k, v] of Object.entries(r.visits.counts)) add("Visits", k, v);
  add("Visits", "completion rate %", r.visits.completionRate);
  for (const [k, v] of Object.entries(r.bookings.counts)) {
    add("Bookings", `${k} count`, v.count);
    add("Bookings", `${k} value INR`, paiseToRupeeString(v.valuePaise));
  }
  add("Bookings", "confirmation rate %", r.bookings.confirmationRate);
  add("Bookings", "Gross pipeline value INR (held, unconfirmed)", paiseToRupeeString(r.bookings.grossPipelinePaise));
  add("Bookings", "Confirmed value INR", paiseToRupeeString(r.bookings.confirmedValuePaise));
  if (r.commission) {
    for (const [k, v] of Object.entries(r.commission.byStatus)) {
      add("Commission", `${k} claims`, v.count);
      add("Commission", `${k} net INR`, paiseToRupeeString(v.netPaise));
    }
    add("Commission", "Payable INR (approved and invoiced, net of payouts)", paiseToRupeeString(r.commission.payablePaise));
    add("Commission", "Paid INR", paiseToRupeeString(r.commission.paidPaise));
  }
  await audit({ actorId: actor.userId, action: "report.export", resource: "report", meta: { filters: r.filters as Prisma.InputJsonObject, rows: rows.length }, requestId: ctx.requestId, ip: ctx.ip });
  return toSafeCsv(["section", "metric", "value"], rows);
}
