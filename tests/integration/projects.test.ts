import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@/server/permissions";

type Services = {
  db: typeof import("@/server/db").db;
  projects: typeof import("@/server/services/projects");
  builders: typeof import("@/server/services/builders");
  inventory: typeof import("@/server/services/inventory");
};
let S: Services;

const RUN = `itest-${randomUUID().slice(0, 8)}`;
const actor = (id: string, roles: Actor["roles"]): Actor => ({ userId: `${RUN}-${id}`, roles, builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: true });
const editor = actor("editor", ["PROJECT_EDITOR"]);
const admin1 = actor("admin1", ["SUPER_ADMIN"]);
const admin2 = actor("admin2", ["SUPER_ADMIN"]);
const sales = actor("sales", ["SALES_EXECUTIVE"]);

const projectIds: string[] = [];
let builderId = "";

function completeDraft(name: string, over: Record<string, unknown> = {}) {
  return {
    name,
    builderId,
    tagline: "A quiet address",
    description: "Test description",
    constructionStatus: "UNDER_CONSTRUCTION",
    possessionDate: "2028-12",
    location: { city: "Pune", locality: "Baner", state: "Maharashtra", pincode: "411045", latitude: 18.56, longitude: 73.78, coordsVerified: true },
    regulatory: { reraNumber: "P52100000000", reraAuthority: "MahaRERA", disclaimer: "" },
    configurations: [{ type: "APARTMENT", bedrooms: 3, label: `${RUN} 3 BHK`, carpetAreaSqft: 1200, priceMinPaise: 1_500_000_000, priceMaxPaise: 1_800_000_000 }],
    amenities: [`${RUN}-pool`],
    media: [{ storageKey: `public/project-media/${randomUUID()}.jpg`, kind: "ILLUSTRATION", alt: "Illustrative plate", isHero: true }],
    seo: { title: `${name} in Baner`, description: "A well-appointed residence in Baner, Pune." },
    ...over,
  };
}

async function save(id: string, draft: unknown) {
  const cur = await S.projects.getProject(editor, id);
  return S.projects.saveDraft(editor, id, { draft, expectedUpdatedAt: cur.updatedAt });
}
async function newProject(name: string, over: Record<string, unknown> = {}) {
  const { id } = await S.projects.createProject(editor, { builderId, name: `${RUN} ${name}` });
  projectIds.push(id);
  await save(id, completeDraft(`${RUN} ${name}`, over));
  return id;
}
async function toApproved(id: string) {
  await S.projects.submitForReview(editor, id, null);
  await S.projects.approveProject(admin1, id, null);
}

beforeAll(async () => {
  process.loadEnvFile(".env");
  process.env.REQUIRE_STAFF_MFA = "false";
  const [{ db }, projects, builders, inventory] = await Promise.all([
    import("@/server/db"),
    import("@/server/services/projects"),
    import("@/server/services/builders"),
    import("@/server/services/inventory"),
  ]);
  S = { db, projects, builders, inventory };
  const b = await builders.createBuilder(admin1, { name: `${RUN} Builder`, contacts: [] });
  builderId = b.id;
});

afterAll(async () => {
  if (!S) return;
  const { db } = S;
  await db.outboxEvent.deleteMany({ where: { resourceId: { in: projectIds } } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { startsWith: RUN } }, { resourceId: { in: projectIds } }, { resource: "builder", resourceId: builderId }] } });
  await db.project.updateMany({ where: { id: { in: projectIds } }, data: { currentVersionId: null, publishedVersionId: null } });
  await db.project.deleteMany({ where: { id: { in: projectIds } } });
  await db.amenity.deleteMany({ where: { name: { startsWith: RUN } } });
  const b = await db.builderProfile.findUnique({ where: { id: builderId }, select: { organizationId: true } });
  if (b) await db.organization.delete({ where: { id: b.organizationId } });
  await db.$disconnect();
});

describe("project workflow", () => {
  it("runs submit -> approve -> publish with numbered immutable versions, audit and outbox", async () => {
    const id = await newProject("Happy");
    await S.projects.submitForReview(editor, id, "ready");
    await S.projects.approveProject(admin1, id, null);
    const r = await S.projects.publishProject(admin2, id);

    const row = await S.db.project.findUniqueOrThrow({ where: { id }, include: { versions: { orderBy: { number: "asc" } }, location: true } });
    expect(row.status).toBe("PUBLISHED");
    expect(row.publishedVersionId).toBeTruthy();
    expect(row.slug).toBe(r.slug);
    expect(row.versions.map((v) => [v.number, v.status])).toEqual([[1, "IN_REVIEW"], [2, "APPROVED"], [3, "PUBLISHED"]]);
    expect(row.publishedVersionId).toBe(row.versions[2]!.id);
    expect(row.location?.city).toBe("Pune");
    const events = await S.db.outboxEvent.findMany({ where: { resourceId: id } });
    expect(events.map((e) => e.type).sort()).toEqual(["ProjectApproved", "ProjectPublished", "ProjectSubmitted"]);
    const audits = await S.db.auditLog.findMany({ where: { resource: "project", resourceId: id } });
    expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(["project.create", "project.submit", "project.approve", "project.publish"]));
  });

  it("blocks self-approval and enforces permissions", async () => {
    const id = await newProject("SelfApprove");
    await S.projects.submitForReview(admin1, id, null);
    await expect(S.projects.approveProject(admin1, id, null)).rejects.toMatchObject({ status: 403 });
    await expect(S.projects.approveProject(editor, id, null)).rejects.toMatchObject({ status: 403 });
    await expect(S.projects.saveDraft(sales, id, { draft: {}, expectedUpdatedAt: new Date().toISOString() })).rejects.toMatchObject({ status: 403 });
    const own = await S.projects.getProject(admin1, id);
    expect(own.actions.approve.allowed).toBe(false);
    const other = await S.projects.getProject(admin2, id);
    expect(other.actions.approve.allowed).toBe(true);
  });

  it("blocks publish when RERA is missing", async () => {
    const id = await newProject("NoRera", { regulatory: { reraNumber: null, reraAuthority: null, disclaimer: "" } });
    await toApproved(id);
    const detail = await S.projects.getProject(admin2, id);
    expect(detail.actions.publish.allowed).toBe(false);
    await expect(S.projects.publishProject(admin2, id)).rejects.toMatchObject({ code: "publish_blocked" });
    const row = await S.db.project.findUniqueOrThrow({ where: { id } });
    expect(row.publishedVersionId).toBeNull();
    expect(row.status).toBe("APPROVED");
  });

  it("rejects submitting an invalid draft with field errors", async () => {
    const id = await newProject("Invalid", { location: { city: "", locality: "", state: "" } });
    await expect(S.projects.submitForReview(editor, id, null)).rejects.toMatchObject({ status: 422, fields: expect.objectContaining({ "location.city": expect.any(String) }) });
  });

  it("keeps unpublished and archived projects out of the public predicate", async () => {
    const isPublic = (id: string) => S.db.project.findFirst({ where: { id, status: "PUBLISHED", deletedAt: null, publishedVersionId: { not: null } } });
    const id = await newProject("Visibility");
    expect(await isPublic(id)).toBeNull();
    await toApproved(id);
    expect(await isPublic(id)).toBeNull();
    await S.projects.publishProject(admin2, id);
    expect(await isPublic(id)).not.toBeNull();
    await S.projects.archiveProject(admin2, id, "test");
    expect(await isPublic(id)).toBeNull();
    const row = await S.db.project.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("ARCHIVED");
    expect(row.publishedVersionId).toBeNull();
  });

  it("edits after publish stay private until re-published, then the old slug redirects", async () => {
    const id = await newProject("Rename");
    await toApproved(id);
    const first = await S.projects.publishProject(admin2, id);
    const before = await S.db.project.findUniqueOrThrow({ where: { id }, include: { publishedVersion: true } });

    await save(id, completeDraft(`${RUN} Rename`, { tagline: "Changed tagline", slug: `${first.slug}-new` }));
    const mid = await S.db.project.findUniqueOrThrow({ where: { id }, include: { publishedVersion: true } });
    expect(mid.publishedVersionId).toBe(before.publishedVersionId);
    expect(mid.slug).toBe(first.slug);
    expect(mid.status).toBe("PUBLISHED");
    expect(JSON.stringify(mid.publishedVersion!.snapshot)).toBe(JSON.stringify(before.publishedVersion!.snapshot));
    const detail = await S.projects.getProject(editor, id);
    expect(detail.stage).toBe("DRAFT");
    expect(detail.dirty).toBe(true);

    await toApproved(id);
    expect((await S.projects.getProject(admin1, id)).stage).toBe("APPROVED");
    const second = await S.projects.publishProject(admin2, id);
    expect(second).toMatchObject({ slug: `${first.slug}-new`, previousSlug: first.slug });
    const redirect = await S.db.slugRedirect.findUnique({ where: { oldSlug: first.slug } });
    expect(redirect?.projectId).toBe(id);
    const after = await S.db.project.findUniqueOrThrow({ where: { id }, include: { versions: true } });
    expect(after.slug).toBe(`${first.slug}-new`);
    expect(after.versions).toHaveLength(6);
  });

  it("rejects a stale draft save (optimistic concurrency)", async () => {
    const id = await newProject("Stale");
    const cur = await S.projects.getProject(editor, id);
    await S.projects.saveDraft(editor, id, { draft: completeDraft(`${RUN} Stale`, { tagline: "first" }), expectedUpdatedAt: cur.updatedAt });
    await expect(
      S.projects.saveDraft(editor, id, { draft: completeDraft(`${RUN} Stale`, { tagline: "second" }), expectedUpdatedAt: cur.updatedAt }),
    ).rejects.toMatchObject({ status: 409 });
    expect((await S.projects.getProject(editor, id)).draft.tagline).toBe("first");
  });

  it("rejects a slug owned by another project", async () => {
    const a = await newProject("SlugA");
    const b = await newProject("SlugB");
    const { slug } = await S.projects.getProject(editor, a);
    await expect(save(b, completeDraft(`${RUN} SlugB`, { slug }))).rejects.toMatchObject({ status: 409 });
  });

  it("locks editing during review until changes are requested", async () => {
    const id = await newProject("Locked");
    await S.projects.submitForReview(editor, id, null);
    await expect(save(id, completeDraft(`${RUN} Locked`, { tagline: "x" }))).rejects.toMatchObject({ status: 409 });
    await S.projects.requestChanges(admin1, id, "Fix the tagline");
    await save(id, completeDraft(`${RUN} Locked`, { tagline: "x" }));
  });

  it("rejects public documents that point at private storage", async () => {
    const id = await newProject("Docs");
    const draft = completeDraft(`${RUN} Docs`, { documents: [{ title: "Brochure", storageKey: "private/project-docs-private/a.pdf", mimeType: "application/pdf", visibility: "PUBLIC" }] });
    await expect(save(id, draft)).rejects.toMatchObject({ status: 422 });
  });
});

describe("inventory", () => {
  it("detects concurrent unit status updates", async () => {
    const id = await newProject("Inventory");
    const { id: unitId, version } = await S.inventory.createUnit(editor, { projectId: id, code: `${RUN}-A101` });
    const results = await Promise.allSettled([
      S.inventory.changeUnitStatus(editor, unitId, { status: "HOLD", expectedVersion: version }),
      S.inventory.changeUnitStatus(admin1, unitId, { status: "UNAVAILABLE", expectedVersion: version }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ status: 409 });
    const unit = await S.db.unit.findUniqueOrThrow({ where: { id: unitId }, include: { events: true } });
    expect(unit.version).toBe(version + 1);
    expect(unit.events).toHaveLength(2);
  });

  it("imports CSV with dry-run, row errors and an atomic apply, and exports it back", async () => {
    const id = await newProject("Import");
    const bad = `code,tower,floor,configuration,price_rupees,status\n${RUN}-1,T1,3,,9500000,AVAILABLE\n${RUN}-2,T1,x,,abc,SOLD\n`;
    const dry = await S.inventory.importUnits(editor, id, bad, true);
    expect(dry.summary).toMatchObject({ create: 1, error: 1 });
    expect(dry.rows.find((r) => r.row === 3)?.errors.length).toBeGreaterThan(0);
    expect(await S.db.unit.count({ where: { projectId: id } })).toBe(0);

    const blocked = await S.inventory.importUnits(editor, id, bad, false);
    expect(blocked.applied).toBe(false);
    expect(await S.db.unit.count({ where: { projectId: id } })).toBe(0);

    const good = `code,tower,floor,price_rupees,status\n${RUN}-1,T1,3,9500000,HOLD\n${RUN}-2,T1,3,,\n`;
    const applied = await S.inventory.importUnits(editor, id, good, false);
    expect(applied).toMatchObject({ applied: true, summary: { create: 2, newTowers: 1, newFloors: 1 } });
    const u = await S.db.unit.findFirstOrThrow({ where: { projectId: id, code: `${RUN}-1` }, include: { prices: true } });
    expect(u.status).toBe("HOLD");
    expect(u.pricePaise).toBe(950_000_000n);
    expect(u.prices).toHaveLength(1);

    const exported = await S.inventory.exportUnitsCsv(editor, id);
    expect(exported.split("\r\n")[0]).toBe("code,tower,floor,configuration,price_rupees,status");
    expect(exported).toContain("9500000.00");
  });
});
