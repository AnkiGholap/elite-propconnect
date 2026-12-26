import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.loadEnvFile?.(".env");
process.env.PRIVACY_HASH_SALT = "itest-priv-salt";

type Svc = typeof import("@/server/services/privacy");
let db: typeof import("@/server/db").db;
let svc: Svc;

const P = "itest-priv";
const actor = { userId: `${P}-actor`, roles: ["SUPER_ADMIN"], builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: true } as never;
const suffix = Math.random().toString(36).slice(2, 8);
const mk = (n: number) => `919${String(Date.now() + n * 7919).slice(-9)}`;
const created = { leads: [] as string[], keys: [] as string[] };

async function lead(contactKey: string, extra: object = {}) {
  const l = await db.lead.create({
    data: { name: `${P} Person`, email: `${P}-${suffix}@example.com`, phone: contactKey, contactKey, source: "WEBSITE", notes: "private note", attribution: { utm: "x" }, ...extra },
  });
  created.leads.push(l.id);
  created.keys.push(contactKey);
  await db.leadActivity.create({ data: { leadId: l.id, kind: "note", body: "called about flat" } });
  await db.consentRecord.create({ data: { leadId: l.id, subjectKey: contactKey, type: "CONTACT", granted: true, textVersion: "v1", source: "website" } });
  return l;
}

beforeAll(async () => {
  ({ db } = await import("@/server/db"));
  svc = await import("@/server/services/privacy");
});

afterAll(async () => {
  await db.consentRecord.deleteMany({ where: { subjectKey: { in: created.keys } } });
  await db.lead.deleteMany({ where: { id: { in: created.leads } } });
  await db.deletionRequest.deleteMany({ where: { OR: [{ contact: { startsWith: P } }, { subjectKey: { in: created.keys } }, { subjectKey: { contains: P } }] } });
  await db.$executeRaw`DELETE FROM rate_limits WHERE "key" LIKE ${`pub:privacy:%${P}%`}`;
  await db.$executeRaw`DELETE FROM rate_limits WHERE "key" LIKE 'pub:privacy:contact:%' AND "windowStart" > now() - interval '5 minutes'`;
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: `${P}-actor` }, { ipAddress: { startsWith: P } }] } });
  await db.auditLog.deleteMany({ where: { action: "privacy.retention.anonymised", resourceId: { in: created.leads } } });
  await db.$disconnect();
});

describe("privacy workflow", () => {
  it("deletion anonymises PII but keeps consent evidence", async () => {
    const key = mk(1);
    const l = await lead(key);
    const req = await db.deletionRequest.create({ data: { subjectKey: key, contact: `${P}-del`, status: "OPEN:deletion" } });
    const out = await svc.runDeletion(actor, req.id, "verified by call");
    expect(out.leads).toBe(1);
    const after = await db.lead.findUniqueOrThrow({ where: { id: l.id } });
    expect(after.name).toBe("Deleted");
    expect(after.email).toBeNull();
    expect(after.phone).toBeNull();
    expect(after.notes).toBeNull();
    expect(after.attribution).toBeNull();
    expect(after.deletedAt).not.toBeNull();
    expect(after.contactKey).toMatch(/^deleted:[0-9a-f]{40}$/);
    const acts = await db.leadActivity.findMany({ where: { leadId: l.id } });
    expect(acts.every((a) => a.body === "[redacted]")).toBe(true);
    const consents = await db.consentRecord.findMany({ where: { leadId: l.id } });
    expect(consents.some((c) => c.granted && c.type === "CONTACT" && c.subjectKey === key)).toBe(true);
    expect(consents.some((c) => !c.granted && c.type === "DATA_PROCESSING")).toBe(true);
    const closed = await db.deletionRequest.findUniqueOrThrow({ where: { id: req.id } });
    expect(closed.status).toBe("DONE:deletion");
    expect(closed.handledById).toBe(`${P}-actor`);
    await expect(svc.runDeletion(actor, req.id, undefined)).rejects.toMatchObject({ status: 409 });
  });

  it("opt-out writes granted=false for every channel", async () => {
    const key = mk(2);
    const l = await lead(key);
    const req = await db.deletionRequest.create({ data: { subjectKey: key, contact: `${P}-opt`, status: "OPEN:optout" } });
    await svc.runOptOut(actor, req.id, undefined);
    const rows = await db.consentRecord.findMany({ where: { leadId: l.id, granted: false } });
    expect(rows.map((r) => r.type).sort()).toEqual(["CONTACT", "MARKETING_EMAIL", "MARKETING_WHATSAPP"]);
    expect((await db.lead.findUniqueOrThrow({ where: { id: l.id } })).deletedAt).toBeNull();
  });

  it("export excludes internal notes and respects permissions", async () => {
    const key = mk(3);
    await lead(key);
    const req = await db.deletionRequest.create({ data: { subjectKey: key, contact: `${P}-exp`, status: "OPEN:access" } });
    const pkg = await svc.exportDataPackage(actor, req.id);
    expect(pkg.leads).toHaveLength(1);
    expect(JSON.stringify(pkg)).not.toContain("private note");
    const sales = { ...(actor as object), roles: ["SALES_EXECUTIVE"] } as never;
    await expect(svc.exportDataPackage(sales, req.id)).rejects.toMatchObject({ status: 403 });
  });

  it("retention sweep anonymises only stale LOST leads and supports dry run", async () => {
    const old = new Date(Date.now() - 400 * 86_400_000);
    const stale = await lead(mk(4), { status: "LOST" });
    const fresh = await lead(mk(5), { status: "LOST" });
    const booked = await lead(mk(6), { status: "BOOKED" });
    await db.leadActivity.updateMany({ where: { leadId: { in: [stale.id, booked.id] } }, data: { createdAt: old } });
    await db.$executeRaw`UPDATE leads SET "updatedAt" = ${old}, "createdAt" = ${old} WHERE id IN (${stale.id}, ${booked.id})`;
    const dry = await svc.runRetentionSweep({ retentionDays: 365, dryRun: true });
    expect(dry.dryRun).toBe(true);
    expect((await db.lead.findUniqueOrThrow({ where: { id: stale.id } })).deletedAt).toBeNull();
    const res = await svc.runRetentionSweep({ retentionDays: 365 });
    expect(res.anonymised).toBeGreaterThanOrEqual(1);
    expect((await db.lead.findUniqueOrThrow({ where: { id: stale.id } })).name).toBe("Deleted");
    expect((await db.lead.findUniqueOrThrow({ where: { id: fresh.id } })).name).toBe(`${P} Person`);
    expect((await db.lead.findUniqueOrThrow({ where: { id: booked.id } })).name).toBe(`${P} Person`);
  });

  it("retention setting is validated and permission-gated", async () => {
    await expect(svc.setRetentionDays(actor, { retentionDays: 5 })).rejects.toThrow();
    const sales = { ...(actor as object), roles: ["SALES_MANAGER"] } as never;
    await expect(svc.setRetentionDays(sales, { retentionDays: 400 })).rejects.toMatchObject({ status: 403 });
    const prev = await db.appSetting.findUnique({ where: { key: "privacy.retentionDays" } });
    await svc.setRetentionDays(actor, { retentionDays: 400 });
    expect(await svc.getRetentionDays()).toBe(400);
    if (prev) await db.appSetting.update({ where: { key: "privacy.retentionDays" }, data: { value: prev.value as number } });
    else await db.appSetting.delete({ where: { key: "privacy.retentionDays" } });
  });
});

describe("public privacy request", () => {
  const ctx = { ip: `${P}-ip-${suffix}` };

  it("returns the same response for a known and an unknown contact", async () => {
    const key = mk(7);
    await lead(key);
    const unknownContact = `${P}-nobody-${suffix}@example.com`;
    const known = await svc.submitPrivacyRequest({ type: "access", contact: key.slice(2) }, ctx);
    const unknown = await svc.submitPrivacyRequest({ type: "access", contact: unknownContact }, ctx);
    expect(known).toEqual(unknown);
    expect(await db.deletionRequest.count({ where: { subjectKey: { in: [key, unknownContact] } } })).toBe(2);
  });

  it("rate limits repeated requests per contact and drops honeypot hits", async () => {
    const contact = `${P}-rl-${suffix}@example.com`;
    for (let i = 0; i < 3; i++) await svc.submitPrivacyRequest({ type: "optout", contact }, { ip: `${P}-ip-rl-${suffix}-${i}` });
    await expect(svc.submitPrivacyRequest({ type: "optout", contact }, { ip: `${P}-ip-rl-${suffix}-x` })).rejects.toMatchObject({ status: 429 });
    const before = await db.deletionRequest.count();
    await svc.submitPrivacyRequest({ type: "access", contact: `${P}-bot-${suffix}@example.com`, website: "http://spam" }, ctx);
    expect(await db.deletionRequest.count()).toBe(before);
  });
});
