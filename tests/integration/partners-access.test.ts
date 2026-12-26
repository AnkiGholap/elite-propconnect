import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanup, createOrg, createPartner, createProject, createUser, loadDb, PREFIX, type Actor } from "./helpers/partner-fixtures";
import { ForbiddenError } from "@/server/permissions";
import { getStorage } from "@/server/storage";

type Db = Awaited<ReturnType<typeof loadDb>>;
let db: Db;
let svc: typeof import("@/server/services/partners");
let published: { id: string };
let draft: { id: string };
let approved: Awaited<ReturnType<typeof createPartner>>;
let pending: Awaited<ReturnType<typeof createPartner>>;
const storedKeys: string[] = [];

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");

beforeAll(async () => {
  db = await loadDb();
  svc = await import("@/server/services/partners");
  const { builder } = await createOrg(db);
  approved = await createPartner(db, "appr");
  pending = await createPartner(db, "pend", "DRAFT");
  published = await createProject(db, builder.id, approved.user.id, "PUBLISHED");
  draft = await createProject(db, builder.id, approved.user.id, "DRAFT");
});

afterAll(async () => {
  for (const k of storedKeys) await getStorage().delete(k);
  await cleanup(db);
  await db.$disconnect();
});

describe("partner project access", () => {
  it("blocks unapproved partners from the project list and detail", async () => {
    await expect(svc.listPartnerProjects(pending.actor)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(svc.getPartnerProject(pending.actor, published.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("re-checks status in the database, not the cached session", async () => {
    const s = await createPartner(db, "susp", "SUSPENDED");
    await expect(svc.listPartnerProjects({ ...s.actor, partnerApproved: true })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("blocks anonymous callers and staff without a partner profile", async () => {
    await expect(svc.listPartnerProjects(null)).rejects.toThrow();
    const staff: Actor = { userId: "x", roles: ["OPERATIONS_ADMIN"], builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: true };
    await expect(svc.listPartnerProjects(staff)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("shows published projects with partner terms but never private notes or internal documents", async () => {
    const list = await svc.listPartnerProjects(approved.actor, { q: PREFIX });
    expect(list.map((p) => p.id)).toContain(published.id);
    expect(list.map((p) => p.id)).not.toContain(draft.id);
    const detail = await svc.getPartnerProject(approved.actor, published.id);
    expect(detail.partnerTerms).toBe("PARTNER-ONLY-TERMS");
    expect(JSON.stringify(detail)).not.toContain("PRIVATE-NOTES-SECRET");
    expect(detail.documents.map((d) => d.title)).toEqual(["Partner brochure"]);
  });

  it("answers 404 for an unpublished project", async () => {
    await expect(svc.getPartnerProject(approved.actor, draft.id)).rejects.toMatchObject({ status: 404 });
  });

  it("does not serve internal documents", async () => {
    await expect(svc.readPartnerProjectDocument(approved.actor, published.id, 1)).rejects.toMatchObject({ status: 404 });
  });
});

describe("partner onboarding", () => {
  it("requires consent and refuses duplicates and staff", async () => {
    const u = await createUser(db, "reg");
    const actor: Actor = { userId: u.id, roles: [], builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: false };
    const body = { companyName: `${PREFIX} Co`, contactName: "Reg User", phone: "9876500001", city: "Pune", serviceRegions: ["Pune"], reraNumber: "" };
    await expect(svc.registerPartner(actor, { ...body, consent: false })).rejects.toThrow();
    const created = await svc.registerPartner(actor, { ...body, consent: true });
    expect(created.status).toBe("DRAFT");
    expect(created.referralCode).toMatch(/^[A-Z2-9]{8}$/);
    const row = await db.partnerProfile.findUnique({ where: { id: created.id } });
    expect(row?.consentAt).toBeTruthy();
    await expect(svc.registerPartner({ ...actor, partnerId: created.id }, { ...body, consent: true })).rejects.toMatchObject({ status: 409 });
    const staff: Actor = { ...actor, roles: ["SALES_MANAGER"] };
    await expect(svc.registerPartner(staff, { ...body, consent: true })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("holds KYC uploads as pending scan without a scanner and refuses to verify them", async () => {
    const p = await createPartner(db, "kyc", "DRAFT");
    const up = await svc.uploadKycDocument(p.actor, { bytes: PDF, declaredMime: "application/pdf", docType: "PAN" });
    const row = await db.partnerKycDocument.findUniqueOrThrow({ where: { id: up.id } });
    storedKeys.push(row.storageKey);
    expect(row.storageKey.startsWith("private/")).toBe(true);
    expect(row.status).toBe("PENDING_SCAN");

    const reviewerUser = await createUser(db, "reviewer");
    const reviewer: Actor = { userId: reviewerUser.id, roles: ["OPERATIONS_ADMIN"], builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: true };
    await expect(svc.verifyKycDocument(reviewer, up.id)).rejects.toMatchObject({ status: 409, code: "scan_unavailable" });
    expect((await db.partnerKycDocument.findUniqueOrThrow({ where: { id: up.id } })).status).toBe("PENDING_SCAN");
  });

  it("rejects spoofed uploads", async () => {
    const p = await createPartner(db, "spoof", "DRAFT");
    await expect(svc.uploadKycDocument(p.actor, { bytes: Buffer.from("not a pdf at all"), declaredMime: "application/pdf", docType: "PAN" })).rejects.toThrow();
  });

  it("blocks submission until profile, agreement and KYC are complete", async () => {
    const p = await createPartner(db, "sub", "DRAFT");
    await expect(svc.submitForReview(p.actor)).rejects.toMatchObject({ status: 422 });
    await svc.acceptAgreement(p.actor, (await import("@/features/partners/schema")).CURRENT_AGREEMENT_VERSION, { ip: "203.0.113.9" });
    const ag = await db.partnerAgreement.findFirstOrThrow({ where: { partnerId: p.profile.id } });
    expect(ag.ipAddress).toBe("203.0.113.9");
    const up = await svc.uploadKycDocument(p.actor, { bytes: PDF, declaredMime: "application/pdf", docType: "GST" });
    storedKeys.push((await db.partnerKycDocument.findUniqueOrThrow({ where: { id: up.id } })).storageKey);
    expect(await svc.submitForReview(p.actor)).toEqual({ status: "PENDING_REVIEW" });
    await expect(svc.submitForReview(p.actor)).rejects.toMatchObject({ status: 409 });
  });
});

describe("partner review separation of duties", () => {
  it("blocks reviewing your own application", async () => {
    const own = await createPartner(db, "self", "PENDING_REVIEW");
    const actor: Actor = { ...own.actor, roles: ["OPERATIONS_ADMIN", "CHANNEL_PARTNER"], mfa: true };
    await expect(svc.approvePartner(actor, own.profile.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(svc.rejectPartner(actor, own.profile.id, { note: "no reason" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await db.partnerProfile.findUniqueOrThrow({ where: { id: own.profile.id } })).status).toBe("PENDING_REVIEW");
  });

  it("requires partner:review, a verified KYC document and the agreement before approval, and audits the decision", async () => {
    const target = await createPartner(db, "tgt", "PENDING_REVIEW");
    const reviewerUser = await createUser(db, "rev2");
    const reviewer: Actor = { userId: reviewerUser.id, roles: ["OPERATIONS_ADMIN"], builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: true };
    const noPerm: Actor = { ...reviewer, roles: ["SALES_EXECUTIVE"] };
    await expect(svc.approvePartner(noPerm, target.profile.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(svc.approvePartner(reviewer, target.profile.id)).rejects.toMatchObject({ status: 409 });
    await db.partnerAgreement.create({ data: { partnerId: target.profile.id, version: (await import("@/features/partners/schema")).CURRENT_AGREEMENT_VERSION, acceptedAt: new Date() } });
    await expect(svc.approvePartner(reviewer, target.profile.id)).rejects.toMatchObject({ status: 409 });
    await db.partnerKycDocument.create({ data: { partnerId: target.profile.id, docType: "PAN", storageKey: "private/none", mimeType: "application/pdf", sizeBytes: 1, status: "VERIFIED" } });
    await svc.approvePartner(reviewer, target.profile.id);
    expect((await db.partnerProfile.findUniqueOrThrow({ where: { id: target.profile.id } })).status).toBe("APPROVED");
    expect(await db.auditLog.count({ where: { action: "partner.approve", resourceId: target.profile.id, actorId: reviewer.userId } })).toBe(1);
    expect(await db.notification.count({ where: { userId: target.user.id, kind: "partner.status" } })).toBe(1);
    await svc.suspendPartner(reviewer, target.profile.id, { note: "Policy breach" });
    await expect(svc.suspendPartner(reviewer, target.profile.id, { note: "Policy breach" })).rejects.toMatchObject({ status: 409 });
  });
});
