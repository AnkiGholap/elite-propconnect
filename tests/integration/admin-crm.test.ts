import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanup, createOrg, createPartner, createProject, createUser, loadDb, PREFIX, type Actor } from "./helpers/partner-fixtures";
import { ForbiddenError } from "@/server/permissions";

type Db = Awaited<ReturnType<typeof loadDb>>;
let db: Db;
let crm: typeof import("@/server/services/crm-admin");
let leadsSvc: typeof import("@/server/services/leads");
let partnersSvc: typeof import("@/server/services/partners");
let settingsSvc: typeof import("@/server/services/settings");
let searchSvc: typeof import("@/server/services/search");
let referrals: typeof import("@/server/services/referrals");

let execA: Actor;
let execB: Actor;
let manager: Actor;
let admin: Actor;
let leadA: string;
let leadB: string;
let formulaLeadId: string;
let builderId: string;
const originalSettings = new Map<string, unknown>();
const ipPrefix = "198.51.100.";

const actorOf = (userId: string, role: Actor["roles"][number]): Actor => ({ userId, roles: [role], builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: true });
const mkLead = (name: string, assignedToId: string | null, extra: Record<string, unknown> = {}) =>
  db.lead.create({ data: { name, phone: `+91${Math.floor(7_000_000_000 + Math.random() * 999_999_999)}`, contactKey: `${PREFIX}-${Math.random().toString(36).slice(2)}`, source: "MANUAL", assignedToId, ...extra } });

beforeAll(async () => {
  db = await loadDb();
  crm = await import("@/server/services/crm-admin");
  leadsSvc = await import("@/server/services/leads");
  partnersSvc = await import("@/server/services/partners");
  settingsSvc = await import("@/server/services/settings");
  searchSvc = await import("@/server/services/search");
  referrals = await import("@/server/services/referrals");

  for (const key of ["lead.lockDays", "partner.kycRequired", "lead.slaHours"]) {
    const row = await db.appSetting.findUnique({ where: { key } });
    originalSettings.set(key, row ? row.value : undefined);
  }

  const { org, builder } = await createOrg(db);
  builderId = builder.id;
  const a = await createUser(db, "execA", [{ role: "SALES_EXECUTIVE", orgId: org.id }]);
  const b = await createUser(db, "execB", [{ role: "SALES_EXECUTIVE", orgId: org.id }]);
  const m = await createUser(db, "manager", [{ role: "SALES_MANAGER", orgId: org.id }]);
  const ad = await createUser(db, "admin", [{ role: "SUPER_ADMIN", orgId: org.id }]);
  execA = actorOf(a.id, "SALES_EXECUTIVE");
  execB = actorOf(b.id, "SALES_EXECUTIVE");
  manager = actorOf(m.id, "SALES_MANAGER");
  admin = actorOf(ad.id, "SUPER_ADMIN");
  leadA = (await mkLead(`${PREFIX} Lead A`, a.id)).id;
  leadB = (await mkLead(`${PREFIX} Lead B`, b.id)).id;
  formulaLeadId = (await mkLead(`=HYPERLINK("http://evil.test","${PREFIX}")`, null, { email: `${PREFIX}-formula@example.test` })).id;
});

afterAll(async () => {
  for (const [key, value] of originalSettings) {
    if (value === undefined) await db.appSetting.deleteMany({ where: { key } });
    else await db.appSetting.upsert({ where: { key }, create: { key, value: value as never }, update: { value: value as never } });
  }
  await db.task.deleteMany({ where: { leadId: { in: [leadA, leadB, formulaLeadId] } } });
  await db.lead.deleteMany({ where: { id: formulaLeadId } });
  await db.auditLog.deleteMany({ where: { resourceId: { in: [formulaLeadId] } } });
  await db.rateLimit.deleteMany({ where: { key: { startsWith: `ref:${ipPrefix}` } } });
  await cleanup(db);
  await db.$disconnect();
});

describe("sales executive scoping", () => {
  it("lists only the executive's own assigned leads", async () => {
    const a = await crm.listLeadsAdmin(execA, crm.parseLeadFilters({ q: PREFIX }));
    expect(a.items.map((l) => l.id)).toEqual([leadA]);
    const b = await crm.listLeadsAdmin(execB, crm.parseLeadFilters({ q: PREFIX }));
    expect(b.items.map((l) => l.id)).toEqual([leadB]);
  });

  it("cannot widen the scope through an assignee filter", async () => {
    const res = await crm.listLeadsAdmin(execA, crm.parseLeadFilters({ q: PREFIX, assigneeId: execB.userId }));
    expect(res.total).toBe(0);
  });

  it("answers 404 for another executive's lead on read, status change, note and task", async () => {
    await expect(crm.getLeadAdmin(execA, leadB)).rejects.toMatchObject({ status: 404 });
    await expect(leadsSvc.updateLeadStatusStaff(execA, leadB, { status: "CONTACTED" })).rejects.toMatchObject({ status: 404 });
    await expect(leadsSvc.addInternalNote(execA, leadB, "hello")).rejects.toMatchObject({ status: 404 });
    await expect(crm.createLeadTask(execA, leadB, { title: "Call back" })).rejects.toMatchObject({ status: 404 });
    expect((await db.lead.findUniqueOrThrow({ where: { id: leadB } })).status).toBe("NEW");
  });

  it("lets the executive work on an assigned lead", async () => {
    const detail = await crm.getLeadAdmin(execA, leadA);
    expect(detail.capabilities).toMatchObject({ write: true, assign: false });
    await leadsSvc.updateLeadStatusStaff(execA, leadA, { status: "CONTACTED" });
    const t = await crm.createLeadTask(execA, leadA, { title: `${PREFIX} follow up` });
    expect(t.id).toBeTruthy();
  });

  it("cannot bulk assign or export, and search excludes other leads", async () => {
    await expect(crm.bulkAssignLeads(execA, { ids: [leadB], auto: true })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(crm.exportLeadsFiltered(execA, { reason: "Quarterly review of leads" })).rejects.toBeInstanceOf(ForbiddenError);
    const hits = await searchSvc.globalSearch(execA, PREFIX);
    expect(hits.leads.map((l) => l.id)).toEqual([leadA]);
    expect(hits.partners).toEqual([]);
    expect(hits.projects).toEqual([]);
  });

  it("gives managers the full list and search", async () => {
    const res = await crm.listLeadsAdmin(manager, crm.parseLeadFilters({ q: PREFIX }));
    expect(res.items.map((l) => l.id).sort()).toEqual([leadA, leadB, formulaLeadId].sort());
    expect((await searchSvc.globalSearch(manager, PREFIX)).leads.length).toBeGreaterThanOrEqual(2);
  });

  it("bulk assign reports leads outside the actor's scope as failures", async () => {
    const res = await crm.bulkAssignLeads(manager, { ids: [leadA, "does-not-exist"], assigneeId: execB.userId });
    expect(res.assigned).toBe(1);
    expect(res.failed).toEqual([{ id: "does-not-exist", message: "Lead not found" }]);
    expect((await db.lead.findUniqueOrThrow({ where: { id: leadA } })).assignedToId).toBe(execB.userId);
  });
});

describe("partner review segregation", () => {
  it("blocks a reviewer from approving or rejecting their own partner account", async () => {
    const p = await createPartner(db, "selfrev", "PENDING_REVIEW");
    const selfAdmin = actorOf(p.user.id, "OPERATIONS_ADMIN");
    await expect(partnersSvc.approvePartner(selfAdmin, p.profile.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(partnersSvc.rejectPartner(selfAdmin, p.profile.id, { note: "not eligible" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await db.partnerProfile.findUniqueOrThrow({ where: { id: p.profile.id } })).status).toBe("PENDING_REVIEW");
  });

  it("requires the review permission and a note when rejecting", async () => {
    const p = await createPartner(db, "perm", "PENDING_REVIEW");
    await expect(partnersSvc.approvePartner(manager, p.profile.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect((async () => partnersSvc.rejectPartner(admin, p.profile.id, { note: "no" }))()).rejects.toBeTruthy();
    await partnersSvc.rejectPartner(admin, p.profile.id, { note: "Documents are illegible" });
    expect((await db.partnerProfile.findUniqueOrThrow({ where: { id: p.profile.id } })).status).toBe("REJECTED");
  });

  it("does not let a document be acted on through another partner's id", async () => {
    const p1 = await createPartner(db, "kyc1", "PENDING_REVIEW");
    const p2 = await createPartner(db, "kyc2", "PENDING_REVIEW");
    const doc = await db.partnerKycDocument.create({ data: { partnerId: p1.profile.id, docType: "PAN", storageKey: `${PREFIX}/none`, mimeType: "application/pdf", sizeBytes: 10 } });
    await expect(crm.assertKycDocOfPartner(admin, p2.profile.id, doc.id)).rejects.toMatchObject({ status: 404 });
    await expect(crm.assertKycDocOfPartner(admin, p1.profile.id, doc.id)).resolves.toBeUndefined();
    await expect(crm.assertKycDocOfPartner(execA, p1.profile.id, doc.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("lead export", () => {
  it("requires a reason, escapes spreadsheet formulas and writes an audit row with the reason", async () => {
    await expect(crm.exportLeadsFiltered(manager, { reason: "short" })).rejects.toBeTruthy();
    const reason = `${PREFIX} finance reconciliation`;
    const { csv, count } = await crm.exportLeadsFiltered(manager, { reason, filters: { q: "HYPERLINK" } });
    expect(count).toBeGreaterThanOrEqual(1);
    expect(csv).toContain(`'=HYPERLINK`);
    expect(csv).not.toMatch(/(^|\r\n|,)"?=HYPERLINK/);
    const row = await db.auditLog.findFirstOrThrow({ where: { action: "lead.export", actorId: manager.userId }, orderBy: { createdAt: "desc" } });
    expect(row.meta).toMatchObject({ scope: "staff", reason, count });
  });
});

describe("settings", () => {
  it("validates values and requires explicit confirmation to turn KYC off, then audits", async () => {
    await settingsSvc.updateSettings(admin, { "partner.kycRequired": true });
    await expect(settingsSvc.updateSettings(admin, { "lead.lockDays": 0 })).rejects.toBeTruthy();
    await expect(settingsSvc.updateSettings(admin, { "lead.slaHours": 5000 })).rejects.toBeTruthy();
    await expect(settingsSvc.updateSettings(admin, { unknownKey: 1 })).rejects.toBeTruthy();
    await expect(settingsSvc.updateSettings(admin, { "partner.kycRequired": false })).rejects.toMatchObject({ status: 422 });
    await expect(settingsSvc.updateSettings(manager, { "lead.lockDays": 30 })).rejects.toBeInstanceOf(ForbiddenError);

    await settingsSvc.updateSettings(admin, { "partner.kycRequired": false, confirmKycDisable: true });
    expect(await settingsSvc.getSettingValue("partner.kycRequired")).toBe(false);
    await settingsSvc.updateSettings(admin, { "partner.kycRequired": false });
    const row = await db.auditLog.findFirstOrThrow({ where: { action: "settings.update", actorId: admin.userId, resourceId: "partner.kycRequired" }, orderBy: { createdAt: "desc" } });
    expect(row.meta).toMatchObject({ "partner.kycRequired": { from: true, to: false } });
  });
});

describe("referral route", () => {
  let partner: Awaited<ReturnType<typeof createPartner>>;
  let active: string;
  let revoked: string;
  let withProject: string;
  let slug: string;

  const hit = async (token: string, ip: string) => {
    const { GET } = await import("@/app/r/[token]/route");
    return GET(new Request(`http://localhost/r/${token}`, { headers: { "x-forwarded-for": ip } }), { params: Promise.resolve({ token }) });
  };

  beforeAll(async () => {
    partner = await createPartner(db, "ref");
    active = `${PREFIX}-act`;
    revoked = `${PREFIX}-rev`;
    withProject = `${PREFIX}-prj`;
    const project = await createProject(db, builderId, partner.user.id, "PUBLISHED");
    slug = `${PREFIX}-tower`;
    await db.project.update({ where: { id: project.id }, data: { slug } });
    await db.referralLink.createMany({
      data: [
        { partnerId: partner.profile.id, token: active, utm: { source: "partner", campaign: "diwali" } },
        { partnerId: partner.profile.id, token: revoked, revokedAt: new Date() },
        { partnerId: partner.profile.id, token: withProject, projectId: project.id, utm: { source: "partner", campaign: null } },
      ],
    });
  });

  it("redirects to the home page with attribution parameters and a 30-day first-party cookie", async () => {
    const res = await hit(active, `${ipPrefix}1`);
    expect(res.status).toBe(302);
    const loc = res.headers.get("location")!;
    expect(loc.startsWith("/?")).toBe(true);
    const qs = new URLSearchParams(loc.split("?")[1]);
    expect(qs.get("ref")).toBe(active);
    expect(qs.get("utm_source")).toBe("partner");
    expect(qs.get("utm_campaign")).toBe("diwali");
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toContain(`epc_ref=${active}`);
    expect(cookie).toContain("Max-Age=2592000");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
  });

  it("lands on the published project page when the link targets one", async () => {
    const res = await hit(withProject, `${ipPrefix}2`);
    expect(res.headers.get("location")!.startsWith(`/projects/${slug}?`)).toBe(true);
  });

  it("counts every click atomically", async () => {
    const before = (await db.referralLink.findUniqueOrThrow({ where: { token: active } })).clicks;
    await Promise.all(Array.from({ length: 12 }, () => referrals.resolveReferralClick(active)));
    expect((await db.referralLink.findUniqueOrThrow({ where: { token: active } })).clicks).toBe(before + 12);
  });

  it("ignores revoked, unknown, malformed and suspended-partner tokens without counting", async () => {
    for (const token of [revoked, `${PREFIX}-nope`, "..%2F..%2Fevil", "a b"]) {
      const res = await hit(token, `${ipPrefix}3`);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe("/");
      expect(res.headers.get("set-cookie")).toBeNull();
    }
    expect((await db.referralLink.findUniqueOrThrow({ where: { token: revoked } })).clicks).toBe(0);

    await db.partnerProfile.update({ where: { id: partner.profile.id }, data: { status: "SUSPENDED" } });
    const before = (await db.referralLink.findUniqueOrThrow({ where: { token: active } })).clicks;
    expect((await hit(active, `${ipPrefix}4`)).headers.get("location")).toBe("/");
    expect((await db.referralLink.findUniqueOrThrow({ where: { token: active } })).clicks).toBe(before);
    await db.partnerProfile.update({ where: { id: partner.profile.id }, data: { status: "APPROVED" } });
  });

  it("never builds a redirect from request input", async () => {
    const res = await hit("//evil.test", `${ipPrefix}5`);
    expect(res.headers.get("location")).toBe("/");
  });

  it("rate limits a noisy client", async () => {
    let last = 0;
    for (let i = 0; i < 125; i++) last = (await hit(`${PREFIX}-flood`, `${ipPrefix}6`)).status;
    expect(last).toBe(429);
  });
});
