import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T>(fn: T) => fn }));

process.loadEnvFile?.(".env");

const P = "itest-pub";
const SECRET = "ITEST-SECRET-PARTNER-TERMS";
const consent = { consent: true as const, privacyVersion: "2026-12-draft-1" };

type Db = typeof import("@/server/db").db;
let db: Db;
let svc: typeof import("@/server/services/public-projects");
let enq: typeof import("@/server/services/enquiries");
let schemas: typeof import("@/features/public/enquiry-schema");
let ids: { org: string; builder: string; published: string; draft: string; deleted: string };

const snapshot = (name: string, extra: object = {}) => ({
  name,
  tagline: "",
  description: "",
  builderId: "x",
  constructionStatus: "NEW_LAUNCH",
  possessionDate: "2029-01",
  totalAreaAcres: null,
  location: { city: "Itestville", locality: "Itest Nagar", state: "KA", pincode: null, addressLine: null, latitude: 12.9, longitude: 77.6, coordsVerified: true, landmarks: [] },
  regulatory: { reraNumber: "R", reraAuthority: "A", reraEvidenceKey: null, disclaimer: "" },
  pricing: { disclaimer: "d", updatedAt: null },
  configurations: [{ type: "APARTMENT", bedrooms: 2, label: "2 BHK", carpetAreaSqft: 900, priceMinPaise: 500_000_000, priceMaxPaise: 600_000_000 }],
  amenities: [],
  media: [],
  documents: [{ title: "Private", storageKey: "private/x.pdf", mimeType: "application/pdf", visibility: "INTERNAL" }],
  seo: { title: "t", description: "d", noindex: false },
  partnerTerms: SECRET,
  privateNotes: SECRET,
  ...extra,
});

async function makeProject(slug: string, name: string, opts: { published: boolean; deleted?: boolean }) {
  const p = await db.project.create({
    data: { builderId: ids.builder, status: opts.published ? "PUBLISHED" : "DRAFT", slug, draft: snapshot(name), createdById: P, deletedAt: opts.deleted ? new Date() : null },
  });
  if (opts.published || opts.deleted) {
    const v = await db.projectVersion.create({ data: { projectId: p.id, number: 1, status: "PUBLISHED", snapshot: snapshot(name), createdById: P } });
    await db.project.update({ where: { id: p.id }, data: { publishedVersionId: v.id, currentVersionId: v.id, publishedAt: new Date() } });
  }
  return p.id;
}

async function cleanup() {
  const leads = await db.lead.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const leadIds = leads.map((l) => l.id);
  await db.outboxEvent.deleteMany({ where: { resourceId: { in: leadIds } } });
  await db.marketingAttribution.deleteMany({ where: { leadId: { in: leadIds } } });
  await db.consentRecord.deleteMany({ where: { OR: [{ leadId: { in: leadIds } }, { subjectKey: { startsWith: P } }, { subjectKey: "919800000001" }] } });
  await db.siteVisit.deleteMany({ where: { leadId: { in: leadIds } } });
  await db.lead.deleteMany({ where: { id: { in: leadIds } } });
  await db.idempotencyKey.deleteMany({ where: { key: { startsWith: "confirm:" } } });
  await db.rateLimit.deleteMany({ where: { key: { startsWith: "pub:" } } });
  await db.slugRedirect.deleteMany({ where: { oldSlug: { startsWith: P } } });
  await db.project.updateMany({ where: { slug: { startsWith: P } }, data: { publishedVersionId: null, currentVersionId: null } });
  await db.projectVersion.deleteMany({ where: { createdById: P } });
  await db.project.deleteMany({ where: { slug: { startsWith: P } } });
  await db.builderProfile.deleteMany({ where: { slug: { startsWith: P } } });
  await db.organization.deleteMany({ where: { slug: { startsWith: P } } });
}

beforeAll(async () => {
  ({ db } = await import("@/server/db"));
  svc = await import("@/server/services/public-projects");
  enq = await import("@/server/services/enquiries");
  schemas = await import("@/features/public/enquiry-schema");
  await cleanup();
  const org = await db.organization.create({ data: { type: "BUILDER", name: `${P} org`, slug: `${P}-org` } });
  const builder = await db.builderProfile.create({ data: { organizationId: org.id, name: `${P} Builder`, slug: `${P}-builder` } });
  ids = { org: org.id, builder: builder.id, published: "", draft: "", deleted: "" };
  ids.published = await makeProject(`${P}-live`, `${P} Live`, { published: true });
  ids.draft = await makeProject(`${P}-draft`, `${P} Draft`, { published: false });
  ids.deleted = await makeProject(`${P}-gone`, `${P} Gone`, { published: true, deleted: true });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("published-only visibility", () => {
  it("lists only published, non-deleted projects and leaks nothing private", async () => {
    const r = await svc.searchPublicProjects({ city: "Itestville" });
    expect(r.items.map((i) => i.slug)).toEqual([`${P}-live`]);
    expect(JSON.stringify(r)).not.toContain(SECRET);
    expect(r.pins).toHaveLength(1);
  });
  it("returns the public detail without partner terms or non-public documents", async () => {
    const r = await svc.getPublicProject(`${P}-live`);
    expect(r.kind).toBe("ok");
    expect(JSON.stringify(r)).not.toContain(SECRET);
    expect(JSON.stringify(r)).not.toContain("private/x.pdf");
  });
  it("treats unpublished and deleted slugs as missing", async () => {
    expect((await svc.getPublicProject(`${P}-draft`)).kind).toBe("missing");
    expect((await svc.getPublicProject(`${P}-gone`)).kind).toBe("missing");
  });
  it("redirects old slugs to the live slug", async () => {
    await db.slugRedirect.create({ data: { oldSlug: `${P}-old`, projectId: ids.published } });
    expect(await svc.getPublicProject(`${P}-old`)).toEqual({ kind: "redirect", slug: `${P}-live` });
  });
});

describe("lead capture", () => {
  const input = (over: Record<string, unknown> = {}) =>
    schemas.enquirySchema.parse({ name: `${P} Buyer`, phone: "98000 00001", projectSlug: `${P}-live`, ...consent, ...over });

  it("requires consent and the current notice version", () => {
    expect(() => schemas.enquirySchema.parse({ name: "Aa", phone: "9800000001", privacyVersion: consent.privacyVersion })).toThrow();
    expect(() => schemas.enquirySchema.parse({ name: "Aa", phone: "9800000001", consent: true, privacyVersion: "old" })).toThrow();
  });

  it("creates one lead, dedupes later enquiries, and records consent and outbox events", async () => {
    const a = await enq.submitEnquiry(input({ attribution: { utm_source: "itest" } }), { ip: "198.51.100.10" });
    const b = await enq.submitEnquiry(input({ phone: "+91 9800000001", message: "second" }), { ip: "198.51.100.11" });
    expect(a.reference).not.toBe(b.reference);

    const leads = await db.lead.findMany({ where: { contactKey: "919800000001" }, include: { activities: true, interests: true, consents: true } });
    expect(leads).toHaveLength(1);
    expect(leads[0]!.activities).toHaveLength(2);
    expect(leads[0]!.interests).toHaveLength(1);
    expect(leads[0]!.consents).toHaveLength(2);
    expect(leads[0]!.consents[0]!.textVersion).toBe("2026-12-draft-1");
    expect(await db.marketingAttribution.count({ where: { leadId: leads[0]!.id, utmSource: "itest" } })).toBe(1);
    const events = await db.outboxEvent.findMany({ where: { resourceId: leads[0]!.id }, select: { type: true } });
    expect(events.map((e) => e.type).sort()).toEqual(["LeadCreated", "LeadInterestAdded"]);

    const c = await enq.getConfirmation(a.reference);
    expect(c).toMatchObject({ kind: "enquiry", projectName: `${P} Live` });
    expect(await enq.getConfirmation("x".repeat(30))).toBeNull();
  });

  it("silently drops honeypot submissions", async () => {
    const before = await db.lead.count();
    const r = await enq.submitEnquiry(input({ name: `${P} Bot`, phone: "9800000002", website: "http://spam" }), { ip: "198.51.100.12" });
    expect(r.reference).toBeTruthy();
    expect(await db.lead.count()).toBe(before);
  });

  it("rejects enquiries for unpublished projects", async () => {
    await expect(enq.submitEnquiry(input({ phone: "9800000003", projectSlug: `${P}-draft` }), { ip: "198.51.100.13" })).rejects.toMatchObject({ status: 422 });
  });

  it("creates a site visit request linked to the lead", async () => {
    const date = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
    const v = schemas.siteVisitSchema.parse({ name: `${P} Visitor`, email: "Itest.Visit@Example.com", projectSlug: `${P}-live`, preferredDate: date, preferredSlot: "EVENING", ...consent });
    await enq.submitSiteVisitRequest(v, { ip: "198.51.100.14" });
    const lead = await db.lead.findFirstOrThrow({ where: { contactKey: "itest.visit@example.com" }, include: { visits: true } });
    expect(lead.visits).toHaveLength(1);
    await db.siteVisit.deleteMany({ where: { leadId: lead.id } });
    await db.consentRecord.deleteMany({ where: { subjectKey: "itest.visit@example.com" } });
  });

  it("rate limits per contact", async () => {
    const run = (n: number) => enq.submitEnquiry(input({ name: `${P} Rate`, phone: "9800000004", message: String(n) }), { ip: `198.51.100.${20 + n}` });
    for (let n = 0; n < 5; n++) await run(n);
    await expect(run(5)).rejects.toMatchObject({ status: 429 });
    await db.consentRecord.deleteMany({ where: { subjectKey: "919800000004" } });
  });

  it("rate limits per IP", async () => {
    const ip = "198.51.100.99";
    for (let n = 0; n < 20; n++) await enq.submitEnquiry(input({ name: `${P} Ip${n}`, phone: `98000100${String(n).padStart(2, "0")}` }), { ip });
    await expect(enq.submitEnquiry(input({ name: `${P} IpX`, phone: "9800010099" }), { ip })).rejects.toMatchObject({ status: 429 });
    await db.consentRecord.deleteMany({ where: { subjectKey: { startsWith: "9198000100" } } });
  });
});
