import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, createOrg, createPartner, createUser, loadDb, phoneSeed, PREFIX, type Actor } from "./helpers/partner-fixtures";
import { ForbiddenError } from "@/server/permissions";
import { LEAD_CONSENT_VERSION } from "@/features/crm/schema";

let sessionActor: Actor | null = null;
vi.mock("@/server/auth/session", () => ({ getActor: async () => sessionActor }));

type Db = Awaited<ReturnType<typeof loadDb>>;
let db: Db;
let svc: typeof import("@/server/services/leads");
let a: Awaited<ReturnType<typeof createPartner>>;
let b: Awaited<ReturnType<typeof createPartner>>;
let leadId: string;
let exec: Actor;
let execUserId: string;

const form = (phone: string) => ({ name: `${PREFIX} Buyer`, phone, consent: true, consentTextVersion: LEAD_CONSENT_VERSION });

beforeAll(async () => {
  db = await loadDb();
  svc = await import("@/server/services/leads");
  const { org } = await createOrg(db);
  a = await createPartner(db, "a");
  b = await createPartner(db, "b");
  const r = await svc.createPartnerLead(a.actor, form(phoneSeed()));
  if (r.outcome !== "created") throw new Error("setup");
  leadId = r.leadId;
  const u = await createUser(db, "exec", [{ role: "SALES_EXECUTIVE", orgId: org.id }]);
  execUserId = u.id;
  exec = { userId: u.id, roles: ["SALES_EXECUTIVE"], builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: true };
});

afterAll(async () => {
  await cleanup(db);
  await db.$disconnect();
});

describe("partner data isolation (service)", () => {
  it("lets the owner read, and hides the lead from another partner with 404", async () => {
    expect((await svc.getPartnerLead(a.actor, leadId)).id).toBe(leadId);
    await expect(svc.getPartnerLead(b.actor, leadId)).rejects.toMatchObject({ status: 404 });
    expect((await svc.listPartnerLeads(b.actor)).items.map((l) => l.id)).not.toContain(leadId);
    expect((await svc.listPartnerLeads(b.actor, { q: PREFIX })).items).toHaveLength(0);
  });

  it("blocks another partner from changing status or adding activity", async () => {
    await expect(svc.updatePartnerLeadStatus(b.actor, leadId, { status: "CONTACTED" })).rejects.toMatchObject({ status: 404 });
    await expect(svc.addPartnerActivity(b.actor, leadId, { kind: "partner_note", body: "hello" })).rejects.toMatchObject({ status: 404 });
    expect((await db.lead.findUniqueOrThrow({ where: { id: leadId } })).status).toBe("NEW");
  });

  it("does not let a forged partnerId on the actor cross the ownership boundary", async () => {
    const forged: Actor = { ...b.actor, partnerId: a.profile.id };
    await expect(svc.getPartnerLead(forged, leadId)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("enforces the transition matrix and the lost reason", async () => {
    await expect(svc.updatePartnerLeadStatus(a.actor, leadId, { status: "QUALIFIED" })).rejects.toMatchObject({ status: 422, code: "invalid_transition" });
    await expect(svc.updatePartnerLeadStatus(a.actor, leadId, { status: "BOOKED" })).rejects.toMatchObject({ status: 422 });
    await expect(svc.updatePartnerLeadStatus(a.actor, leadId, { status: "LOST" })).rejects.toThrow();
    const before = (await db.lead.findUniqueOrThrow({ where: { id: leadId } })).score;
    await svc.updatePartnerLeadStatus(a.actor, leadId, { status: "CONTACTED" });
    await svc.updatePartnerLeadStatus(a.actor, leadId, { status: "QUALIFIED" });
    const lead = await db.lead.findUniqueOrThrow({ where: { id: leadId }, include: { statusHistory: true } });
    expect(lead.status).toBe("QUALIFIED");
    expect(lead.score).toBeGreaterThan(before);
    expect(lead.firstContactedAt).toBeTruthy();
    expect(lead.statusHistory.map((h) => h.toStatus).sort()).toEqual(["CONTACTED", "NEW", "QUALIFIED"]);
  });

  it("records a lost reason and then freezes the lead for partners", async () => {
    await svc.updatePartnerLeadStatus(a.actor, leadId, { status: "LOST", reason: "Bought elsewhere" });
    expect((await db.lead.findUniqueOrThrow({ where: { id: leadId } })).lostReason).toBe("Bought elsewhere");
    await expect(svc.updatePartnerLeadStatus(a.actor, leadId, { status: "CONTACTED" })).rejects.toMatchObject({ status: 422 });
  });

  it("never returns internal staff notes to the partner", async () => {
    await db.leadActivity.create({ data: { leadId, kind: "internal_note", body: "STAFF-ONLY-NOTE" } });
    await db.lead.update({ where: { id: leadId }, data: { assignedToId: execUserId } });
    const view = await svc.getPartnerLead(a.actor, leadId);
    expect(JSON.stringify(view)).not.toContain("STAFF-ONLY-NOTE");
    expect(JSON.stringify(view)).not.toContain(execUserId);
  });

  it("blocks writes after ownership expired", async () => {
    const r = await svc.createPartnerLead(a.actor, form(phoneSeed()));
    if (r.outcome !== "created") throw new Error("setup");
    await db.lead.update({ where: { id: r.leadId }, data: { ownershipExpiresAt: new Date(Date.now() - 1000) } });
    await expect(svc.updatePartnerLeadStatus(a.actor, r.leadId, { status: "CONTACTED" })).rejects.toMatchObject({ status: 409 });
    await expect(svc.addPartnerActivity(a.actor, r.leadId, { kind: "partner_note", body: "late" })).rejects.toMatchObject({ status: 409 });
  });
});

describe("staff scoping", () => {
  it("hides unassigned leads from an assigned-only role with 404, and shows assigned ones", async () => {
    const r = await svc.createPartnerLead(a.actor, form(phoneSeed()));
    if (r.outcome !== "created") throw new Error("setup");
    await expect(svc.getLeadStaff(exec, r.leadId)).rejects.toMatchObject({ status: 404 });
    await expect(svc.updateLeadStatusStaff(exec, r.leadId, { status: "CONTACTED" })).rejects.toMatchObject({ status: 404 });
    await db.lead.update({ where: { id: r.leadId }, data: { assignedToId: execUserId } });
    expect((await svc.getLeadStaff(exec, r.leadId)).id).toBe(r.leadId);
    await svc.updateLeadStatusStaff(exec, r.leadId, { status: "CONTACTED" });
  });

  it("denies partners the staff API", async () => {
    await expect(svc.getLeadStaff(a.actor, leadId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(svc.listLeadsStaff(a.actor)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(svc.listDisputes(a.actor)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("partner API routes", () => {
  const call = async (actor: Actor | null, fn: "GET" | "PATCH", path: string, body?: unknown) => {
    sessionActor = actor;
    if (path === "status") {
      const { PATCH } = await import("@/app/api/partner/leads/[id]/status/route");
      return PATCH(new Request("http://localhost/x", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ id: leadId }) });
    }
    const { GET } = await import("@/app/api/partner/leads/[id]/route");
    void fn;
    return GET(new Request("http://localhost/x"), { params: Promise.resolve({ id: leadId }) });
  };

  it("returns 401 without a session", async () => {
    expect((await call(null, "GET", "lead")).status).toBe(401);
  });
  it("returns 404 for another partner's lead on read and update", async () => {
    expect((await call(b.actor, "GET", "lead")).status).toBe(404);
    expect((await call(b.actor, "PATCH", "status", { status: "CONTACTED" })).status).toBe(404);
  });
  it("returns the lead for the owner", async () => {
    const res = await call(a.actor, "GET", "lead");
    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe(leadId);
  });
  it("returns 422 for an invalid transition", async () => {
    const r = await svc.createPartnerLead(a.actor, form(phoneSeed()));
    if (r.outcome !== "created") throw new Error("setup");
    sessionActor = a.actor;
    const { PATCH } = await import("@/app/api/partner/leads/[id]/status/route");
    const res = await PATCH(new Request("http://localhost/x", { method: "PATCH", body: JSON.stringify({ status: "BOOKED" }) }), { params: Promise.resolve({ id: r.leadId }) });
    expect(res.status).toBe(422);
  });
});
