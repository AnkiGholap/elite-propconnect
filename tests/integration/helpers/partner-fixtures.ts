import { randomBytes } from "node:crypto";

try {
  process.loadEnvFile(".env");
} catch {
  /* env provided by the runner */
}

export const PREFIX = `itest-${randomBytes(4).toString("hex")}`;

type Db = typeof import("@/server/db").db;
export type Actor = import("@/server/permissions").Actor;

export async function loadDb(): Promise<Db> {
  return (await import("@/server/db")).db;
}

export const SNAPSHOT_BASE = {
  tagline: "",
  description: "Synthetic test project",
  constructionStatus: "UPCOMING",
  location: { city: "Testville", locality: "Test Nagar", state: "Maharashtra" },
  regulatory: {},
  pricing: {},
  seo: {},
  partnerTerms: "PARTNER-ONLY-TERMS",
  privateNotes: "PRIVATE-NOTES-SECRET",
  documents: [
    { title: "Partner brochure", storageKey: "private/x/partner.pdf", mimeType: "application/pdf", visibility: "PARTNER" },
    { title: "Internal costing", storageKey: "private/x/internal.pdf", mimeType: "application/pdf", visibility: "INTERNAL" },
  ],
};

export function phoneSeed() {
  return `9${Math.floor(100_000_000 + Math.random() * 899_999_999)}`;
}

export async function createUser(db: Db, tag: string, roles: { role: import("@/generated/prisma/enums").RoleKey; orgId: string }[] = []) {
  const user = await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: `${PREFIX}-${tag}@example.test` } });
  for (const r of roles) await db.userMembership.create({ data: { userId: user.id, organizationId: r.orgId, role: r.role } });
  return user;
}

export async function createPartner(db: Db, tag: string, status: "APPROVED" | "DRAFT" | "PENDING_REVIEW" | "SUSPENDED" = "APPROVED") {
  const user = await createUser(db, `partner-${tag}`);
  const profile = await db.partnerProfile.create({
    data: {
      userId: user.id,
      companyName: `${PREFIX} ${tag} Realty`,
      contactName: `${tag} Contact`,
      phone: "+919800000000",
      city: "Testville",
      serviceRegions: ["Testville"],
      status,
      referralCode: `${PREFIX}-${tag}`.toUpperCase().slice(0, 20),
      consentAt: new Date(),
    },
  });
  const actor: Actor = { userId: user.id, roles: ["CHANNEL_PARTNER"], builderOrgIds: [], partnerId: profile.id, partnerApproved: status === "APPROVED", mfa: false };
  return { user, profile, actor };
}

export async function createOrg(db: Db) {
  const org = await db.organization.create({ data: { type: "BROKERAGE", name: `${PREFIX} org`, slug: `${PREFIX}-org` } });
  const builderOrg = await db.organization.create({ data: { type: "BUILDER", name: `${PREFIX} builder org`, slug: `${PREFIX}-borg` } });
  const builder = await db.builderProfile.create({ data: { organizationId: builderOrg.id, name: `${PREFIX} builder`, slug: `${PREFIX}-builder` } });
  return { org, builderOrg, builder };
}

export async function createProject(db: Db, builderId: string, createdById: string, status: "PUBLISHED" | "DRAFT") {
  const { projectDraftSchema } = await import("@/features/projects/schema");
  const snapshot = projectDraftSchema.parse({ ...SNAPSHOT_BASE, name: `${PREFIX} ${status} project`, builderId });
  const project = await db.project.create({ data: { builderId, status, draft: snapshot, createdById } });
  if (status === "PUBLISHED") {
    const version = await db.projectVersion.create({ data: { projectId: project.id, number: 1, status: "PUBLISHED", snapshot, createdById } });
    return db.project.update({ where: { id: project.id }, data: { publishedVersionId: version.id, currentVersionId: version.id, publishedAt: new Date() } });
  }
  return project;
}

export async function cleanup(db: Db) {
  const users = await db.user.findMany({ where: { email: { startsWith: PREFIX } }, select: { id: true } });
  const userIds = users.map((u) => u.id);
  const partners = await db.partnerProfile.findMany({ where: { userId: { in: userIds } }, select: { id: true } });
  const partnerIds = partners.map((p) => p.id);
  const leads = await db.lead.findMany({ where: { OR: [{ ownerPartnerId: { in: partnerIds } }, { name: { startsWith: PREFIX } }] }, select: { id: true, contactKey: true } });
  const leadIds = leads.map((l) => l.id);
  const disputeIds = (await db.leadDispute.findMany({ where: { leadId: { in: leadIds } }, select: { id: true } })).map((d) => d.id);
  await db.outboxEvent.deleteMany({ where: { resourceId: { in: leadIds } } });
  await db.consentRecord.deleteMany({ where: { OR: [{ leadId: { in: leadIds } }, { subjectKey: { in: leads.map((l) => l.contactKey) } }] } });
  await db.lead.deleteMany({ where: { id: { in: leadIds } } });
  await db.task.deleteMany({ where: { assigneeId: { in: userIds } } });
  await db.supportTicket.deleteMany({ where: { userId: { in: userIds } } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: userIds } }, { resourceId: { in: [...leadIds, ...partnerIds] } }] } });
  await db.rateLimit.deleteMany({ where: { OR: partnerIds.map((id) => ({ key: { contains: id } })).concat(userIds.map((id) => ({ key: { contains: id } }))) } });
  await db.referralLink.deleteMany({ where: { partnerId: { in: partnerIds } } });
  await db.partnerProfile.deleteMany({ where: { id: { in: partnerIds } } });
  const builders = await db.builderProfile.findMany({ where: { slug: { startsWith: PREFIX } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { builderId: { in: builders.map((b) => b.id) } }, select: { id: true } });
  await db.project.updateMany({ where: { id: { in: projects.map((p) => p.id) } }, data: { publishedVersionId: null, currentVersionId: null } });
  await db.projectVersion.deleteMany({ where: { projectId: { in: projects.map((p) => p.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.builderProfile.deleteMany({ where: { id: { in: builders.map((b) => b.id) } } });
  const refIds = [...leadIds, ...partnerIds, ...disputeIds];
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: userIds } }, ...refIds.map((id) => ({ dedupeKey: { contains: id } }))] } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.organization.deleteMany({ where: { slug: { startsWith: PREFIX } } });
}
