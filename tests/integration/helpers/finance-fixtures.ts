import { cleanup, createOrg, createPartner, createProject, createUser, PREFIX, type Actor } from "./partner-fixtures";

type Db = typeof import("@/server/db").db;
export { PREFIX, createPartner, type Actor };

export const staff = (userId: string, role: Actor["roles"][number]): Actor => ({ userId, roles: [role], builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: true });

let counter = 0;

/** Synthetic world: org, builder, one published project, staff actors. All names carry the itest prefix. */
export async function world(db: Db) {
  const { org, builder } = await createOrg(db);
  const owner = await createUser(db, "owner", [{ role: "SUPER_ADMIN", orgId: org.id }]);
  const project = await createProject(db, builder.id, owner.id, "PUBLISHED");
  const mk = async (tag: string, role: Actor["roles"][number]) => staff((await createUser(db, tag, [{ role, orgId: org.id }])).id, role);
  return {
    org,
    builder,
    project,
    superAdmin: staff(owner.id, "SUPER_ADMIN"),
    ops: await mk("ops", "OPERATIONS_ADMIN"),
    finance: await mk("finance", "FINANCE_APPROVER"),
    exec: await mk("exec", "SALES_EXECUTIVE"),
  };
}

export async function newUnit(db: Db, projectId: string, pricePaise: bigint | null = 10_000_000_00n) {
  counter++;
  return db.unit.create({ data: { projectId, code: `${PREFIX}-U${counter}`, pricePaise, statusSource: "itest" } });
}

export async function newLead(db: Db, partnerId: string | null, tag: string, name?: string) {
  counter++;
  return db.lead.create({
    data: {
      name: name ?? `${PREFIX} ${tag}`,
      phone: `+9199${String(10_000_000 + counter).padStart(8, "0")}`,
      contactKey: `${PREFIX}-${tag}-${counter}`,
      source: partnerId ? "PARTNER" : "MANUAL",
      status: "NEGOTIATION",
      ownerPartnerId: partnerId,
      ownershipExpiresAt: partnerId ? new Date(Date.now() + 30 * 86_400_000) : null,
    },
  });
}

export async function finalCleanup(db: Db) {
  const builders = await db.builderProfile.findMany({ where: { slug: { startsWith: PREFIX } }, select: { id: true } });
  const projects = (await db.project.findMany({ where: { builderId: { in: builders.map((b) => b.id) } }, select: { id: true } })).map((p) => p.id);
  const users = (await db.user.findMany({ where: { email: { startsWith: PREFIX } }, select: { id: true } })).map((u) => u.id);
  const partners = (await db.partnerProfile.findMany({ where: { userId: { in: users } }, select: { id: true } })).map((p) => p.id);
  const leads = (await db.lead.findMany({ where: { OR: [{ ownerPartnerId: { in: partners } }, { name: { startsWith: PREFIX } }] }, select: { id: true } })).map((l) => l.id);
  const bookings = (await db.booking.findMany({ where: { OR: [{ projectId: { in: projects } }, { leadId: { in: leads } }] }, select: { id: true } })).map((b) => b.id);
  const claims = (await db.commissionClaim.findMany({ where: { OR: [{ bookingId: { in: bookings } }, { partnerId: { in: partners } }] }, select: { id: true } })).map((c) => c.id);
  const visits = (await db.siteVisit.findMany({ where: { OR: [{ leadId: { in: leads } }, { projectId: { in: projects } }] }, select: { id: true } })).map((v) => v.id);
  const rules = (await db.commissionRule.findMany({ where: { projectId: { in: projects } }, select: { id: true } })).map((r) => r.id);
  const versions = (await db.commissionRuleVersion.findMany({ where: { ruleId: { in: rules } }, select: { id: true } })).map((v) => v.id);
  const units = (await db.unit.findMany({ where: { projectId: { in: projects } }, select: { id: true } })).map((u) => u.id);
  const docs = await db.bookingDocument.findMany({ where: { bookingId: { in: bookings } }, select: { storageKey: true } });
  const { getStorage } = await import("@/server/storage");
  for (const d of docs) await getStorage().delete(d.storageKey);
  const { rm } = await import("node:fs/promises");
  const root = process.env.STORAGE_LOCAL_DIR ?? "./uploads-dev";
  for (const id of bookings) await rm(`${root}/private/bookings/${id}`, { recursive: true, force: true });

  const refIds = [...bookings, ...claims, ...visits, ...versions, ...units, ...rules];
  await db.notification.deleteMany({ where: { OR: refIds.map((id) => ({ dedupeKey: { contains: id } })) } });
  await db.auditLog.deleteMany({ where: { OR: [{ resourceId: { in: refIds } }, { actorId: { in: users } }] } });
  await db.commissionClaim.deleteMany({ where: { id: { in: claims } } });
  await db.booking.deleteMany({ where: { id: { in: bookings } } });
  await db.siteVisit.deleteMany({ where: { id: { in: visits } } });
  await db.commissionRule.deleteMany({ where: { id: { in: rules } } });
  await db.leadStatusHistory.deleteMany({ where: { leadId: { in: leads } } });
  await db.unit.deleteMany({ where: { id: { in: units } } });
  await db.rateLimit.deleteMany({ where: { OR: [...partners, ...users].map((id) => ({ key: { contains: id } })) } });
  await cleanup(db);
}
