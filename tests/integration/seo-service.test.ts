import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T>(fn: T) => fn }));

process.loadEnvFile?.(".env");

const P = "itest-seo";
type Db = typeof import("@/server/db").db;
type Actor = import("@/server/permissions").Actor;
let db: Db;
let svc: typeof import("@/server/services/seo");
const SETTING_KEYS = ["seo.redirects", "seo.keywords", "seo.calendar"];
let backup: { key: string; value: unknown }[] = [];

const actor = (roles: Actor["roles"]): Actor => ({ userId: P, roles, builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: true });
const admin = actor(["SUPER_ADMIN"]);
const sales = actor(["SALES_EXECUTIVE"]);

async function cleanup() {
  await db.post.deleteMany({ where: { slug: { startsWith: P } } });
  const loc = await db.locality.findMany({ where: { slug: { startsWith: P } }, select: { id: true } });
  await db.appSetting.deleteMany({ where: { key: { in: loc.map((l) => `cms.locality.${l.id}`) } } });
  await db.locality.deleteMany({ where: { slug: { startsWith: P } } });
  await db.auditLog.deleteMany({ where: { actorId: P } });
}

beforeAll(async () => {
  ({ db } = await import("@/server/db"));
  svc = await import("@/server/services/seo");
  backup = (await db.appSetting.findMany({ where: { key: { in: SETTING_KEYS } } })).map((r) => ({ key: r.key, value: r.value }));
  await db.appSetting.deleteMany({ where: { key: { in: SETTING_KEYS } } });
  await cleanup();
});

afterAll(async () => {
  await cleanup();
  await db.appSetting.deleteMany({ where: { key: { in: SETTING_KEYS } } });
  for (const b of backup) await db.appSetting.create({ data: { key: b.key, value: b.value as never } });
  await db.$disconnect();
});

describe("redirect manager", () => {
  it("rejects loops, duplicates and off-site targets", async () => {
    await svc.createRedirect(admin, { from: "/itest-seo-a", to: "/itest-seo-b" });
    await expect(svc.createRedirect(admin, { from: "/itest-seo-b", to: "/itest-seo-a" })).rejects.toMatchObject({ status: 409 });
    await expect(svc.createRedirect(admin, { from: "/itest-seo-a", to: "/elsewhere" })).rejects.toMatchObject({ status: 409 });
    await expect(svc.createRedirect(admin, { from: "/itest-seo-c", to: "https://evil.example/x" })).rejects.toMatchObject({ status: 422 });
    await expect(svc.createRedirect(admin, { from: "/itest-seo-c", to: "//evil.example" })).rejects.toMatchObject({ status: 422 });
  });

  it("requires seo:manage", async () => {
    await expect(svc.createRedirect(sales, { from: "/itest-seo-z", to: "/y" })).rejects.toMatchObject({ status: 403 });
    await expect(svc.listRedirects(null)).rejects.toMatchObject({ status: 401 });
  });

  it("resolveRedirect returns only same-site targets", async () => {
    expect(await svc.resolveRedirect("/itest-seo-a/")).toEqual({ to: "/itest-seo-b", status: 301 });
    expect(await svc.resolveRedirect("/itest-seo-none")).toBeNull();
    expect(await svc.resolveRedirect("//evil.example")).toBeNull();
  });

  it("deleting a rule removes it and audits", async () => {
    const { rules } = await svc.listRedirects(admin);
    await svc.deleteRedirect(admin, rules[0]!.id);
    expect((await svc.listRedirects(admin)).rules).toHaveLength(0);
    expect(await db.auditLog.count({ where: { actorId: P, action: "seo.redirect.delete" } })).toBe(1);
  });
});

describe("entity SEO approval", () => {
  it("post: approval needs a passing checklist, edits withdraw it", async () => {
    const post = await db.post.create({ data: { slug: `${P}-post`, title: "Itest post", body: "x", status: "PUBLISHED" } });
    await expect(svc.setSeoApproval(admin, "post", post.id, true)).rejects.toMatchObject({ status: 409 });

    await svc.updateEntitySeo(admin, "post", post.id, { title: "A reasonably descriptive page title here", description: "d".repeat(100) });
    const approved = await svc.setSeoApproval(admin, "post", post.id, true);
    expect(approved.seo.approved).toBe(true);
    expect(approved.seo.approvedBy).toBe(P);

    const edited = await svc.updateEntitySeo(admin, "post", post.id, { title: "A reasonably descriptive page title here", description: "e".repeat(100) });
    expect(edited.seo.approved).toBe(false);
  });

  it("rejects off-site canonical and non-permitted actors", async () => {
    const post = await db.post.findFirstOrThrow({ where: { slug: `${P}-post` } });
    await expect(svc.updateEntitySeo(admin, "post", post.id, { canonical: "https://evil.example/x" })).rejects.toMatchObject({ status: 422 });
    await expect(svc.updateEntitySeo(sales, "post", post.id, { title: "x" })).rejects.toMatchObject({ status: 403 });
  });

  it("locality: stores SEO beside other setting properties", async () => {
    const loc = await db.locality.create({ data: { city: "Itestville", name: "Itest Nagar", slug: `${P}-loc`, status: "PUBLISHED" } });
    await db.appSetting.create({ data: { key: `cms.locality.${loc.id}`, value: { guide: { overview: "keep me" } } } });
    await svc.updateEntitySeo(admin, "locality", loc.id, { title: "Locality title that is long enough to pass", description: "d".repeat(90) });
    const row = await db.appSetting.findUniqueOrThrow({ where: { key: `cms.locality.${loc.id}` } });
    const value = row.value as { guide: { overview: string }; seo: { title: string } };
    expect(value.guide.overview).toBe("keep me");
    expect(value.seo.title).toContain("Locality title");
  });
});

describe("planning", () => {
  it("creates, updates and deletes keywords with validation", async () => {
    await expect(svc.createPlanItem(admin, "keywords", { keyword: "" })).rejects.toThrow();
    const k = await svc.createPlanItem(admin, "keywords", { keyword: "itest-seo flats", intent: "commercial" });
    const u = await svc.updatePlanItem(admin, "keywords", k.id, { keyword: "itest-seo flats", intent: "commercial", status: "targeting" });
    expect(u).toMatchObject({ status: "targeting" });
    await svc.deletePlanItem(admin, "keywords", k.id);
    expect(await svc.listPlan(admin, "keywords")).toHaveLength(0);
  });

  it("validates calendar dates", async () => {
    await expect(svc.createPlanItem(admin, "calendar", { title: "Post", dueDate: "tomorrow" })).rejects.toThrow();
    const c = await svc.createPlanItem(admin, "calendar", { title: "Post", dueDate: "2027-01-15" });
    expect(c).toMatchObject({ kind: "post", status: "idea" });
  });
});

describe("integrations", () => {
  it("reports NOT_CONFIGURED without credentials", () => {
    const saved = { ga: process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID, gsc: process.env.GSC_SITE_URL };
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    delete process.env.GSC_SITE_URL;
    expect(svc.getIntegrationStatuses().map((s) => s.status)).toEqual(["NOT_CONFIGURED", "NOT_CONFIGURED"]);
    if (saved.ga) process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = saved.ga;
    if (saved.gsc) process.env.GSC_SITE_URL = saved.gsc;
  });
});
