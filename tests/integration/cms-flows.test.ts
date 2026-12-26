import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.loadEnvFile?.(".env");

const P = "itest-cms";
type Svc = typeof import("@/server/services/cms");
type Db = typeof import("@/server/db").db;
type Actor = import("@/server/permissions").Actor;

let db: Db;
let svc: Svc;
const created: { kind: "post" | "page" | "locality"; id: string }[] = [];
let savedRedirects: unknown = undefined;
let savedSite: unknown = undefined;

const actor = (userId: string, role: Actor["roles"][number]): Actor => ({ userId, roles: [role], builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: true });
const editor = actor(`${P}-editor`, "MARKETING_EDITOR");
const mgrA = actor(`${P}-mgr-a`, "MARKETING_MANAGER");
const mgrB = actor(`${P}-mgr-b`, "MARKETING_MANAGER");

const words = (n: number, seed: string) => Array.from({ length: n }, (_, i) => `${seed}${i}`).join(" ");
const post = (slug: string, body: string, title = `${P} ${slug} headline`) => ({ title, slug: `${P}-${slug}`, excerpt: `${P} excerpt for ${slug} that is long enough to count`, body });

async function mk(kind: "post" | "page" | "locality", content: unknown) {
  const { id } = await svc.createEntity(mgrA, kind, content);
  created.push({ kind, id });
  return id;
}

beforeAll(async () => {
  db = (await import("@/server/db")).db;
  svc = await import("@/server/services/cms");
  savedRedirects = (await db.appSetting.findUnique({ where: { key: "seo.redirects" } }))?.value;
  savedSite = (await db.appSetting.findUnique({ where: { key: "cms.site" } }))?.value;
});

afterAll(async () => {
  for (const { kind, id } of created) {
    if (kind === "post") await db.post.deleteMany({ where: { id } });
    else if (kind === "page") await db.cmsPage.deleteMany({ where: { id } });
    else await db.locality.deleteMany({ where: { id } });
    await db.appSetting.deleteMany({ where: { key: { in: [`cms.state.${kind}.${id}`, `cms.locality.${id}`] } } });
    await db.auditLog.deleteMany({ where: { resourceId: id } });
  }
  await db.faq.deleteMany({ where: { question: { startsWith: P } } });
  await db.auditLog.deleteMany({ where: { actorId: { startsWith: P } } });
  if (savedRedirects === undefined) await db.appSetting.deleteMany({ where: { key: "seo.redirects" } });
  else await db.appSetting.update({ where: { key: "seo.redirects" }, data: { value: savedRedirects as object } });
  if (savedSite === undefined) await db.appSetting.deleteMany({ where: { key: "cms.site" } });
  else await db.appSetting.update({ where: { key: "cms.site" }, data: { value: savedSite as object } });
  await db.$disconnect();
});

describe("cms publishing workflow", () => {
  it("blocks publishing when the checklist fails (thin content)", async () => {
    const id = await mk("post", post("thin", "far too short"));
    await svc.submitForReview(editor, "post", id);
    await expect(svc.publishEntity(mgrB, "post", id)).rejects.toMatchObject({ code: "checklist_failed" });
    expect((await db.post.findUnique({ where: { id } }))?.status).toBe("IN_REVIEW");
  });

  it("requires review before publish, and a different person than the last editor", async () => {
    const id = await mk("post", post("sod", words(200, "w")));
    await expect(svc.publishEntity(mgrB, "post", id)).rejects.toMatchObject({ status: 409 });
    await svc.submitForReview(mgrA, "post", id);
    await expect(svc.publishEntity(mgrA, "post", id)).rejects.toMatchObject({ status: 403 });
    await expect(svc.publishEntity(editor, "post", id)).rejects.toMatchObject({ status: 403 });
    await svc.publishEntity(mgrB, "post", id);
    const row = await db.post.findUnique({ where: { id } });
    expect(row?.status).toBe("PUBLISHED");
    expect(row?.publishedAt).not.toBeNull();
  });

  it("keeps live content while a pending edit is reviewed, then supports rollback and slug redirects", async () => {
    const id = await mk("post", post("live", words(200, "a")));
    await svc.submitForReview(editor, "post", id);
    await svc.publishEntity(mgrB, "post", id);

    await svc.saveEntity(editor, "post", id, post("live-renamed", words(200, "b")));
    expect((await db.post.findUnique({ where: { id } }))?.slug).toBe(`${P}-live`);
    const detail = await svc.getEntity(editor, "post", id);
    expect(detail.hasPending).toBe(true);

    await svc.submitForReview(editor, "post", id);
    await svc.publishEntity(mgrB, "post", id);
    expect((await db.post.findUnique({ where: { id } }))?.slug).toBe(`${P}-live-renamed`);
    const rules = (await db.appSetting.findUnique({ where: { key: "seo.redirects" } }))?.value as { from: string; to: string }[];
    expect(rules.some((r) => r.from === `/blog/${P}-live` && r.to === `/blog/${P}-live-renamed`)).toBe(true);

    const revs = (await svc.getEntity(mgrA, "post", id)).revisions.filter((r) => r.published);
    const first = revs[revs.length - 1]!;
    await expect(svc.rollbackEntity(editor, "post", id, first.n)).rejects.toMatchObject({ status: 403 });
    await svc.rollbackEntity(mgrA, "post", id, first.n);
    expect((await db.post.findUnique({ where: { id } }))?.slug).toBe(`${P}-live`);
  });

  it("sitemap content lists only published, indexable posts and pages", async () => {
    const draft = await mk("post", post("map-draft", words(200, "d")));
    const pub = await mk("post", post("map-pub", words(200, "p")));
    await svc.submitForReview(editor, "post", pub);
    await svc.publishEntity(mgrB, "post", pub);
    const page = await mk("page", { title: `${P} map page`, slug: `${P}-map-page`, sections: [{ type: "text", heading: "Hi", body: words(80, "pg") }] });
    await svc.submitForReview(editor, "page", page);
    const inReviewPage = await mk("page", { title: `${P} review page`, slug: `${P}-review-page`, sections: [{ type: "text", heading: "Hi", body: words(80, "rv") }] });
    await svc.submitForReview(editor, "page", inReviewPage);
    await svc.publishEntity(mgrB, "page", page);

    const map = await svc.listSitemapContent();
    const postSlugs = map.posts.map((p) => p.slug);
    expect(postSlugs).toContain(`${P}-map-pub`);
    expect(postSlugs).not.toContain(`${P}-map-draft`);
    expect(map.pages.map((p) => p.slug)).toContain(`${P}-map-page`);
    expect(map.pages.map((p) => p.slug)).not.toContain(`${P}-review-page`);

    await db.post.update({ where: { id: pub }, data: { seo: { noindex: true } } });
    expect((await svc.listSitemapContent()).posts.map((p) => p.slug)).not.toContain(`${P}-map-pub`);
    expect(draft).toBeTruthy();
    expect(await svc.getPublishedPost(`${P}-map-draft`)).toBeNull();
  });

  it("blocks locality publish without hero alt text", async () => {
    const id = await mk("locality", {
      city: `${P}-city`,
      name: `${P} Nagar`,
      slug: `${P}-nagar`,
      summary: words(60, "s"),
      gettingAround: words(70, "g"),
      livingHere: words(70, "l"),
      amenitiesAndSchools: words(70, "m"),
      investmentNotes: words(70, "i"),
      sourcesNote: "Site visit and municipal data, Dec 2026",
      bestFor: ["families"],
      heroImageKey: "public/cms/00000000-0000-0000-0000-000000000000.jpg",
      heroAlt: "",
    });
    await svc.submitForReview(editor, "locality", id);
    await expect(svc.publishEntity(mgrB, "locality", id)).rejects.toMatchObject({ code: "checklist_failed" });
    await svc.saveEntity(mgrA, "locality", id, { ...(await svc.getEntity(mgrA, "locality", id)).working, heroAlt: "Tree-lined street at dusk" });
    await svc.submitForReview(mgrA, "locality", id);
    await svc.publishEntity(mgrB, "locality", id);
    expect((await svc.getPublishedLocality(`${P}-nagar`))?.content.name).toBe(`${P} Nagar`);
  });

  it("rejects duplicate slugs with a conflict", async () => {
    await mk("post", post("dup", words(10, "x")));
    await expect(svc.createEntity(mgrA, "post", post("dup", words(10, "y"), `${P} other title`))).rejects.toMatchObject({ status: 409 });
  });
});

describe("faqs and site content", () => {
  it("only publishers can publish FAQs", async () => {
    await expect(svc.createFaq(editor, { question: `${P} question one?`, answer: "An answer here.", published: true })).rejects.toMatchObject({ status: 403 });
    const f = await svc.createFaq(editor, { question: `${P} question two?`, answer: "An answer here.", published: false });
    await expect(svc.updateFaq(editor, f.id, { question: f.question, answer: f.answer, published: true })).rejects.toMatchObject({ status: 403 });
    const ok = await svc.updateFaq(mgrA, f.id, { question: f.question, answer: f.answer, published: true });
    expect(ok.published).toBe(true);
  });

  it("testimonials need recorded consent; publishing site content needs a second person", async () => {
    const base = { home: { heroTitle: `${P} hero`, heroSubtitle: "", featuredProjectIds: [] }, banners: [], nav: { header: [], footer: [] } };
    const t = { id: "t1", quote: "Helpful and honest.", author: "A. Buyer", role: "", consentRecorded: false, consentNote: "", published: true };
    await expect(svc.saveSiteDraft(editor, { ...base, testimonials: [t] })).rejects.toMatchObject({ status: 422 });
    await svc.saveSiteDraft(editor, { ...base, testimonials: [{ ...t, consentRecorded: true, consentNote: "Signed form 12, drive folder X" }] });
    await expect(svc.publishSite(editor, {})).rejects.toMatchObject({ status: 403 });
    await svc.saveSiteDraft(mgrA, { ...base, testimonials: [{ ...t, consentRecorded: true, consentNote: "Signed form 12, drive folder X" }] });
    await expect(svc.publishSite(mgrA, {})).rejects.toMatchObject({ status: 403 });
    await svc.publishSite(mgrB, {});
    const pub = await svc.getPublicSiteContent();
    expect(pub.testimonials.map((x) => x.author)).toContain("A. Buyer");
    expect(pub.home.heroTitle).toBe(`${P} hero`);
  });
});
