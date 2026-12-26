import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanup, createOrg, createPartner, createProject, createUser, loadDb, phoneSeed, PREFIX, type Actor } from "./helpers/partner-fixtures";
import { ForbiddenError } from "@/server/permissions";
import { LEAD_CONSENT_VERSION } from "@/features/crm/schema";

type Db = Awaited<ReturnType<typeof loadDb>>;
let db: Db;
let svc: typeof import("@/server/services/leads");
let partners: Awaited<ReturnType<typeof createPartner>>[];
let projectId: string;
let staff: Actor;
let staffUserId: string;

const form = (phone: string, extra: Record<string, unknown> = {}) => ({
  name: `${PREFIX} Buyer`,
  phone,
  consent: true,
  consentTextVersion: LEAD_CONSENT_VERSION,
  ...extra,
});

beforeAll(async () => {
  db = await loadDb();
  svc = await import("@/server/services/leads");
  const { builder, org } = await createOrg(db);
  partners = [];
  for (const t of ["a", "b", "c", "d", "e"]) partners.push(await createPartner(db, t));
  projectId = (await createProject(db, builder.id, partners[0]!.user.id, "PUBLISHED")).id;
  const u = await createUser(db, "ops", [{ role: "OPERATIONS_ADMIN", orgId: org.id }]);
  staffUserId = u.id;
  staff = { userId: u.id, roles: ["OPERATIONS_ADMIN"], builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: true };
});

afterAll(async () => {
  await cleanup(db);
  await db.$disconnect();
});

const countByKey = (key: string) => db.lead.count({ where: { contactKey: key, deletedAt: null } });

describe("lead registration, consent and dedupe", () => {
  it("requires explicit consent with the current text version", async () => {
    const a = partners[0]!.actor;
    await expect(svc.createPartnerLead(a, { ...form(phoneSeed()), consent: false })).rejects.toThrow();
    const { consent: _c, ...noConsent } = form(phoneSeed());
    void _c;
    await expect(svc.createPartnerLead(a, noConsent)).rejects.toThrow();
    await expect(svc.createPartnerLead(a, form(phoneSeed(), { consentTextVersion: "stale" }))).rejects.toThrow();
  });

  it("creates a lead with ownership window, consent record, history and interests", async () => {
    const phone = phoneSeed();
    const r = await svc.createPartnerLead(partners[0]!.actor, form(phone, { projectIds: [projectId], preferences: { timeline: "3M", budgetMinPaise: 1, budgetMaxPaise: 2 } }), { ip: "203.0.113.5" });
    expect(r.outcome).toBe("created");
    if (r.outcome !== "created") return;
    const lead = await db.lead.findUniqueOrThrow({ where: { id: r.leadId }, include: { consents: true, statusHistory: true, interests: true } });
    expect(lead.ownerPartnerId).toBe(partners[0]!.profile.id);
    expect(lead.contactKey).toBe(`91${phone}`);
    expect(lead.consents).toHaveLength(1);
    expect(lead.consents[0]).toMatchObject({ type: "CONTACT", granted: true, textVersion: LEAD_CONSENT_VERSION, ipAddress: "203.0.113.5" });
    expect(lead.statusHistory).toHaveLength(1);
    expect(lead.interests).toHaveLength(1);
    expect(lead.score).toBeGreaterThan(0);
    const setting = await db.appSetting.findUnique({ where: { key: "lead.lockDays" } });
    const days = typeof setting?.value === "number" ? setting.value : 90;
    expect(Math.abs(lead.ownershipExpiresAt!.getTime() - (Date.now() + days * 86_400_000))).toBeLessThan(60_000);
    expect(await db.outboxEvent.count({ where: { resourceId: lead.id, type: "lead.created" } })).toBe(1);
  });

  it("rejects projects that are not published", async () => {
    await expect(svc.createPartnerLead(partners[0]!.actor, form(phoneSeed(), { projectIds: ["does-not-exist"] }))).rejects.toMatchObject({ status: 422 });
  });

  it("blocks unapproved partners", async () => {
    const d = await createPartner(db, "unappr", "DRAFT");
    await expect(svc.createPartnerLead(d.actor, form(phoneSeed()))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("blocks a duplicate across formats without creating a row or disclosing the owner", async () => {
    const phone = phoneSeed();
    const first = await svc.createPartnerLead(partners[0]!.actor, form(phone));
    expect(first.outcome).toBe("created");
    const dup = await svc.createPartnerLead(partners[1]!.actor, form(`+91 ${phone.slice(0, 5)} ${phone.slice(5)}`));
    expect(dup).toEqual({ outcome: "duplicate" });
    expect(JSON.stringify(dup)).not.toContain(partners[0]!.profile.id);
    expect(await countByKey(`91${phone}`)).toBe(1);
    const again = await svc.createPartnerLead(partners[0]!.actor, form(phone));
    expect(again.outcome).toBe("existing");
    expect(await countByKey(`91${phone}`)).toBe(1);
  });

  it("matches on email even when the phone differs", async () => {
    const email = `${PREFIX}-dupe@Example.test`;
    expect((await svc.createPartnerLead(partners[0]!.actor, form(phoneSeed(), { email }))).outcome).toBe("created");
    const dup = await svc.createPartnerLead(partners[1]!.actor, form("", { email: email.toLowerCase() }));
    expect(dup.outcome).toBe("duplicate");
  });

  it("allows a new owner once the previous ownership expired", async () => {
    const phone = phoneSeed();
    const first = await svc.createPartnerLead(partners[0]!.actor, form(phone));
    if (first.outcome !== "created") throw new Error("setup");
    await db.lead.update({ where: { id: first.leadId }, data: { ownershipExpiresAt: new Date(Date.now() - 1000) } });
    const second = await svc.createPartnerLead(partners[1]!.actor, form(phone));
    expect(second.outcome).toBe("created");
  });

  it("creates exactly one lead when five partners submit the same contact in parallel", async () => {
    const phone = phoneSeed();
    const results = await Promise.all(partners.map((p) => svc.createPartnerLead(p.actor, form(phone))));
    expect(results.filter((r) => r.outcome === "created")).toHaveLength(1);
    expect(results.filter((r) => r.outcome === "duplicate")).toHaveLength(4);
    expect(await countByKey(`91${phone}`)).toBe(1);
  });

  it("creates exactly one lead when one partner double-submits in parallel", async () => {
    const phone = phoneSeed();
    const a = partners[2]!.actor;
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => svc.createPartnerLead(a, form(phone))));
    expect(results.filter((r) => r.outcome === "created")).toHaveLength(1);
    expect(results.filter((r) => r.outcome === "existing")).toHaveLength(4);
    expect(await countByKey(`91${phone}`)).toBe(1);
  });
});

describe("disputes and ownership transfer", () => {
  it("gives the same answer whether or not a conflicting lead exists", async () => {
    const phone = phoneSeed();
    const owned = await svc.createPartnerLead(partners[0]!.actor, form(phone));
    if (owned.outcome !== "created") throw new Error("setup");
    const hit = await svc.raiseDuplicateDispute(partners[1]!.actor, { phone, note: "I registered this first" });
    const miss = await svc.raiseDuplicateDispute(partners[1]!.actor, { phone: phoneSeed() });
    expect(hit).toEqual(miss);
    const disputes = await db.leadDispute.findMany({ where: { leadId: owned.leadId } });
    expect(disputes).toHaveLength(1);
    expect(disputes[0]).toMatchObject({ raisedByPartnerId: partners[1]!.profile.id, status: "OPEN" });
    await svc.raiseDuplicateDispute(partners[1]!.actor, { phone });
    expect(await db.leadDispute.count({ where: { leadId: owned.leadId } })).toBe(1);
  });

  it("only staff with lead:dispute can resolve, a transfer is audited with assignment history, and the previous owner loses access", async () => {
    const phone = phoneSeed();
    const owned = await svc.createPartnerLead(partners[0]!.actor, form(phone));
    if (owned.outcome !== "created") throw new Error("setup");
    await svc.raiseDuplicateDispute(partners[1]!.actor, { phone });
    const dispute = await db.leadDispute.findFirstOrThrow({ where: { leadId: owned.leadId } });

    await expect(svc.resolveDispute(partners[1]!.actor, dispute.id, { decision: "TRANSFER", resolution: "Self approve" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(svc.transferOwnership(partners[0]!.actor, owned.leadId, { toPartnerId: partners[1]!.profile.id, reason: "Self serve transfer" })).rejects.toBeInstanceOf(ForbiddenError);

    await svc.resolveDispute(staff, dispute.id, { decision: "TRANSFER", resolution: "Earlier registration proof verified" });
    const lead = await db.lead.findUniqueOrThrow({ where: { id: owned.leadId } });
    expect(lead.ownerPartnerId).toBe(partners[1]!.profile.id);
    expect(await db.leadAssignment.count({ where: { leadId: owned.leadId, method: "DISPUTE_TRANSFER", assignedById: staffUserId } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "lead.ownership_transfer", resourceId: owned.leadId } })).toBe(1);
    await expect(svc.getPartnerLead(partners[0]!.actor, owned.leadId)).rejects.toMatchObject({ status: 404 });
    expect((await svc.getPartnerLead(partners[1]!.actor, owned.leadId)).id).toBe(owned.leadId);
    await expect(svc.resolveDispute(staff, dispute.id, { decision: "KEEP", resolution: "Second attempt" })).rejects.toMatchObject({ status: 409 });
  });

  it("assigns manually and by round-robin with history and audit", async () => {
    const { org } = { org: await db.organization.findFirstOrThrow({ where: { slug: `${PREFIX}-org` } }) };
    const e1 = await createUser(db, "exec1", [{ role: "SALES_EXECUTIVE", orgId: org.id }]);
    await createUser(db, "exec2", [{ role: "SALES_EXECUTIVE", orgId: org.id }]);
    const l1 = await svc.createPartnerLead(partners[0]!.actor, form(phoneSeed()));
    const l2 = await svc.createPartnerLead(partners[0]!.actor, form(phoneSeed()));
    if (l1.outcome !== "created" || l2.outcome !== "created") throw new Error("setup");
    await svc.assignLead(staff, l1.leadId, e1.id);
    expect((await db.lead.findUniqueOrThrow({ where: { id: l1.leadId } })).assignedToId).toBe(e1.id);
    await expect(svc.assignLead(staff, l1.leadId, partners[0]!.user.id)).rejects.toMatchObject({ status: 422 });
    const r1 = await svc.autoAssignLead(staff, l1.leadId);
    const r2 = await svc.autoAssignLead(staff, l2.leadId);
    expect(r1.assigneeId).not.toBe(r2.assigneeId);
    expect(await db.leadAssignment.count({ where: { leadId: l1.leadId } })).toBe(2);
    expect(await db.leadAssignment.count({ where: { leadId: l1.leadId, active: true } })).toBe(1);
    await expect(svc.assignLead(partners[0]!.actor, l1.leadId, e1.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("export", () => {
  it("escapes formulas and only exports the partner's own leads", async () => {
    const p = partners[3]!;
    const evil = await svc.createPartnerLead(p.actor, form(phoneSeed(), { name: "=HYPERLINK(\"http://evil\")" }));
    expect(evil.outcome).toBe("created");
    const csv = await svc.exportPartnerLeads(p.actor);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).not.toMatch(/(^|,)"?=HYPERLINK/m);
    const other = await svc.exportPartnerLeads(partners[4]!.actor);
    expect(other).not.toContain("HYPERLINK");
    await expect(svc.exportLeadsStaff(p.actor)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.auditLog.count({ where: { action: "lead.export", actorId: p.user.id } })).toBe(1);
  });
});
