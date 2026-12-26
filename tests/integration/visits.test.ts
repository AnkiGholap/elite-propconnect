import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ForbiddenError } from "@/server/permissions";
import { createPartner, finalCleanup, newLead, world } from "./helpers/finance-fixtures";
import { loadDb } from "./helpers/partner-fixtures";

type Db = Awaited<ReturnType<typeof loadDb>>;
let db: Db;
let svc: typeof import("@/server/services/visits");
let w: Awaited<ReturnType<typeof world>>;
let a: Awaited<ReturnType<typeof createPartner>>;
let b: Awaited<ReturnType<typeof createPartner>>;

const inDays = (d: number, hour = 10) => {
  const t = new Date(Date.now() + d * 86_400_000);
  t.setUTCHours(hour, 0, 0, 0);
  return t;
};

beforeAll(async () => {
  db = await loadDb();
  svc = await import("@/server/services/visits");
  w = await world(db);
  a = await createPartner(db, "vs-a");
  b = await createPartner(db, "vs-b");
});

afterAll(async () => {
  await finalCleanup(db);
  await db.$disconnect();
});

async function request(lead: string, at?: Date) {
  return svc.requestPartnerVisit(a.actor, { leadId: lead, projectId: w.project.id, ...(at ? { scheduledAt: at.toISOString() } : {}) });
}

describe("visit requests", () => {
  it("creates a REQUESTED visit with an event trail and blocks other partners", async () => {
    const lead = await newLead(db, a.profile.id, "req");
    const { id } = await request(lead.id);
    const v = await db.siteVisit.findUniqueOrThrow({ where: { id }, include: { events: true } });
    expect(v.status).toBe("REQUESTED");
    expect(v.events.map((e) => e.kind)).toEqual(["requested"]);
    await expect(svc.requestPartnerVisit(b.actor, { leadId: lead.id, projectId: w.project.id })).rejects.toMatchObject({ status: 404 });
    await expect(svc.getPartnerVisit(b.actor, id)).rejects.toMatchObject({ status: 404 });
    expect((await svc.listPartnerVisits(b.actor)).map((x) => x.id)).not.toContain(id);
    await expect(svc.actOnPartnerVisit(b.actor, id, { action: "cancel" })).rejects.toMatchObject({ status: 404 });
  });

  it("blocks unapproved partners", async () => {
    const draft = await createPartner(db, "vs-draft", "DRAFT");
    const lead = await newLead(db, draft.profile.id, "draftvisit");
    await expect(svc.requestPartnerVisit(draft.actor, { leadId: lead.id, projectId: w.project.id })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects a second request in the same slot (double booking) but allows a different day", async () => {
    const lead = await newLead(db, a.profile.id, "dbl");
    const slot = inDays(5);
    await request(lead.id, slot);
    await expect(request(lead.id, new Date(slot.getTime() + 30 * 60_000))).rejects.toMatchObject({ status: 409 });
    await expect(request(lead.id, inDays(6))).resolves.toHaveProperty("id");
  });

  it("serialises concurrent identical requests", async () => {
    const lead = await newLead(db, a.profile.id, "conc");
    const slot = inDays(8);
    const res = await Promise.allSettled([request(lead.id, slot), request(lead.id, slot), request(lead.id, slot)]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.siteVisit.count({ where: { leadId: lead.id } })).toBe(1);
  });

  it("refuses past times and unpublished projects", async () => {
    const lead = await newLead(db, a.profile.id, "past");
    await expect(request(lead.id, new Date(Date.now() - 86_400_000))).rejects.toMatchObject({ status: 422 });
    await expect(svc.requestPartnerVisit(a.actor, { leadId: lead.id, projectId: "no-such-project" })).rejects.toMatchObject({ status: 422 });
  });
});

describe("visit lifecycle", () => {
  it("schedules, reschedules, completes and moves a qualified lead to site visit", async () => {
    const lead = await newLead(db, a.profile.id, "life");
    await db.lead.update({ where: { id: lead.id }, data: { status: "QUALIFIED" } });
    const { id } = await request(lead.id);
    await expect(svc.actOnVisitStaff(w.ops, id, { action: "complete", outcome: "INTERESTED" })).rejects.toMatchObject({ status: 422, code: "invalid_transition" });
    await svc.actOnVisitStaff(w.ops, id, { action: "schedule", scheduledAt: inDays(2).toISOString() });
    await svc.actOnPartnerVisit(a.actor, id, { action: "reschedule", scheduledAt: inDays(3).toISOString(), reason: "Customer asked" });
    expect((await db.siteVisit.findUniqueOrThrow({ where: { id } })).status).toBe("RESCHEDULED");

    await expect(svc.actOnVisitStaff(w.ops, id, { action: "complete", outcome: "INTERESTED" })).rejects.toMatchObject({ status: 409 });
    await db.siteVisit.update({ where: { id }, data: { scheduledAt: new Date(Date.now() - 3_600_000) } });
    await svc.actOnVisitStaff(w.ops, id, { action: "complete", outcome: "WANTS_BOOKING", feedback: "Liked the 3BHK" });
    const v = await db.siteVisit.findUniqueOrThrow({ where: { id }, include: { events: true } });
    expect(v.status).toBe("COMPLETED");
    expect(v.outcome).toBe("WANTS_BOOKING");
    expect(v.events.map((e) => e.kind).sort()).toEqual(["complete", "requested", "reschedule", "schedule"].sort());
    expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("SITE_VISIT");
    await expect(svc.actOnVisitStaff(w.ops, id, { action: "cancel" })).rejects.toMatchObject({ status: 422 });
  });

  it("records no-shows and cancellations", async () => {
    const lead = await newLead(db, a.profile.id, "ns");
    const { id } = await request(lead.id);
    await svc.actOnVisitStaff(w.ops, id, { action: "schedule", scheduledAt: inDays(4).toISOString() });
    await db.siteVisit.update({ where: { id }, data: { scheduledAt: new Date(Date.now() - 1000) } });
    await svc.actOnVisitStaff(w.ops, id, { action: "no_show", note: "Did not arrive" });
    expect((await db.siteVisit.findUniqueOrThrow({ where: { id } })).status).toBe("NO_SHOW");

    const { id: id2 } = await request(lead.id, inDays(9));
    await svc.actOnPartnerVisit(a.actor, id2, { action: "cancel", reason: "Not needed" });
    expect((await db.siteVisit.findUniqueOrThrow({ where: { id: id2 } })).status).toBe("CANCELLED");
  });

  it("limits assignment-scoped staff to their own leads", async () => {
    const lead = await newLead(db, a.profile.id, "scope");
    const { id } = await request(lead.id);
    await expect(svc.actOnVisitStaff(w.exec, id, { action: "schedule", scheduledAt: inDays(2).toISOString() })).rejects.toMatchObject({ status: 404 });
    await db.lead.update({ where: { id: lead.id }, data: { assignedToId: w.exec.userId } });
    await expect(svc.actOnVisitStaff(w.exec, id, { action: "schedule", scheduledAt: inDays(2).toISOString() })).resolves.toMatchObject({ status: "SCHEDULED" });
    await expect(svc.actOnVisitStaff(a.actor, id, { action: "cancel" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("customer confirmation link", () => {
  it("exposes only first name and project, expires, and confirms once", async () => {
    const lead = await newLead(db, a.profile.id, "link", "Anjali Verma-Secret");
    const { id } = await request(lead.id);
    await expect(svc.actOnPartnerVisit(a.actor, id, { action: "link" })).rejects.toMatchObject({ status: 409 });
    await svc.actOnVisitStaff(w.ops, id, { action: "schedule", scheduledAt: inDays(2).toISOString() });
    const link = (await svc.actOnPartnerVisit(a.actor, id, { action: "link" })) as { path: string; expiresAt: Date };
    const token = link.path.replace("/visit/", "");
    const stored = await db.siteVisit.findUniqueOrThrow({ where: { id } });
    expect(stored.confirmToken).not.toBe(token);

    const view = await svc.getVisitByToken(token);
    expect(view).not.toBeNull();
    expect(Object.keys(view!).sort()).toEqual(["confirmed", "firstName", "projectName", "scheduledAt", "status"]);
    expect(view!.firstName).toBe("Anjali");
    expect(JSON.stringify(view)).not.toContain("Secret");
    expect(await svc.getVisitByToken("short")).toBeNull();
    expect(await svc.getVisitByToken("A".repeat(32))).toBeNull();

    expect(await svc.confirmVisitByToken(token, `itest-${id}`)).toBe("confirmed");
    expect(await svc.confirmVisitByToken(token, `itest-${id}`)).toBe("already");

    await db.siteVisit.update({ where: { id }, data: { confirmTokenExpiresAt: new Date(Date.now() - 1000) } });
    expect(await svc.getVisitByToken(token)).toBeNull();
    expect(await svc.confirmVisitByToken(token, `itest-${id}`)).toBe("invalid");
  });
});

describe("reminders", () => {
  it("notifies once per visit time and recipient", async () => {
    const lead = await newLead(db, a.profile.id, "remind");
    await db.lead.update({ where: { id: lead.id }, data: { assignedToId: w.exec.userId } });
    const { id } = await request(lead.id);
    const soon = new Date(Date.now() + 5 * 3_600_000);
    await svc.actOnVisitStaff(w.ops, id, { action: "schedule", scheduledAt: soon.toISOString() });
    const first = await svc.sendVisitReminders(new Date());
    expect(first.created).toBeGreaterThanOrEqual(2);
    const second = await svc.sendVisitReminders(new Date());
    expect(second.created).toBe(0);
    expect(await db.notification.count({ where: { dedupeKey: { contains: `visit:${id}:` }, kind: "visit.reminder" } })).toBe(2);
  });
});
