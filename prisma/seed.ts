import { hashPassword } from "better-auth/crypto";
import { db } from "@/server/db";
import type { RoleKey } from "@/generated/prisma/enums";
import { projectDraftSchema, slugify, type ProjectDraft } from "@/features/projects/schema";
import { BUILDERS, DEMO_PROJECTS, type DemoProject } from "./demo-data";
import { seedCrm } from "./demo-crm";
import { DEMO_MEDIA, writeDemoMedia } from "./demo-media";

const DEFAULT_PASSWORD = "Epc-Local-Dev-Only-Passw0rd!2026";
const STORAGE_ROOT = process.env.STORAGE_LOCAL_DIR ?? "./uploads-dev";

type UserSeed = { email: string; name: string; role: RoleKey; org: "epc" | "halcyon" | null };

const STAFF: UserSeed[] = [
  { email: "admin@epc.test", name: "Aarav Mehta", role: "SUPER_ADMIN", org: "epc" },
  { email: "ops@epc.test", name: "Kavya Iyer", role: "OPERATIONS_ADMIN", org: "epc" },
  { email: "editor@epc.test", name: "Rohan Shah", role: "PROJECT_EDITOR", org: "epc" },
  { email: "sales.mgr@epc.test", name: "Sneha Kapoor", role: "SALES_MANAGER", org: "epc" },
  { email: "sales.exec@epc.test", name: "Vikram Rao", role: "SALES_EXECUTIVE", org: "epc" },
  { email: "marketing.mgr@epc.test", name: "Ishita Bose", role: "MARKETING_MANAGER", org: "epc" },
  { email: "marketing.ed@epc.test", name: "Dev Malhotra", role: "MARKETING_EDITOR", org: "epc" },
  { email: "finance@epc.test", name: "Anil Joshi", role: "FINANCE_APPROVER", org: "epc" },
  { email: "builder@epc.test", name: "Rhea Kulkarni", role: "BUILDER_USER", org: "halcyon" },
];

const AMENITIES: [string, string][] = [
  ["Clubhouse", "Lifestyle"], ["Swimming pool", "Sports"], ["Gymnasium", "Sports"], ["Children's play area", "Family"],
  ["Landscaped gardens", "Outdoors"], ["Jogging track", "Sports"], ["Co-working lounge", "Work"], ["Indoor games room", "Lifestyle"],
  ["24x7 security", "Safety"], ["Power backup", "Utilities"], ["EV charging", "Utilities"], ["Rainwater harvesting", "Sustainability"],
  ["Multipurpose hall", "Lifestyle"], ["Senior citizens' corner", "Family"], ["Covered parking", "Utilities"],
];

const crToPaise = (cr: number) => Math.round(cr * 10_000_000 * 100);

async function ensureUser(seed: UserSeed, passwordHash: string, orgId: string | null) {
  let user = await db.user.findUnique({ where: { email: seed.email } });
  if (!user) {
    user = await db.user.create({
      data: { email: seed.email, name: seed.name, emailVerified: true, twoFactorEnabled: false, active: true },
    });
    await db.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash } });
  } else if (user.name !== seed.name) {
    user = await db.user.update({ where: { id: user.id }, data: { name: seed.name } });
  }
  if (orgId) {
    await db.userMembership.upsert({
      where: { userId_organizationId_role: { userId: user.id, organizationId: orgId, role: seed.role } },
      update: { active: true },
      create: { userId: user.id, organizationId: orgId, role: seed.role },
    });
  }
  return user;
}

function buildDraft(p: DemoProject, builderId: string, slug: string, index: number, now: Date): ProjectDraft {
  return projectDraftSchema.parse({
    name: p.name,
    tagline: p.tagline,
    description: p.description,
    builderId,
    constructionStatus: p.status,
    possessionDate: p.possession,
    totalAreaAcres: p.acres,
    location: {
      city: p.city, locality: p.locality, state: p.state, pincode: p.pincode, addressLine: p.address,
      latitude: p.lat, longitude: p.lng, coordsVerified: true, landmarks: p.landmarks,
    },
    regulatory: {
      reraNumber: `DEMO-P${String(index + 1).padStart(4, "0")}`,
      reraAuthority: p.authority,
      reraEvidenceKey: null,
      disclaimer: "Demo registration number for development only. Not a real RERA registration.",
    },
    pricing: {
      disclaimer: "Demo prices for development only. Indicative, exclusive of taxes and charges. Not an offer or quotation.",
      updatedAt: now.toISOString(),
    },
    configurations: p.cfgs.map((c) => ({
      type: c.type, bedrooms: c.bedrooms, label: c.label, carpetAreaSqft: c.area,
      priceMinPaise: crToPaise(c.minCr), priceMaxPaise: crToPaise(c.maxCr),
    })),
    amenities: p.amenities,
    media: DEMO_MEDIA.map((m, i) => ({
      storageKey: `public/demo/${slug}-${m.suffix}.svg`, kind: m.kind, alt: m.alt(p.name), isHero: i === 0,
    })),
    documents: [],
    seo: {
      title: `${p.name} in ${p.locality}, ${p.city}`.slice(0, 70),
      description: `${p.tagline} ${p.cfgs.map((c) => c.label).join(", ")} in ${p.locality}, ${p.city}.`.slice(0, 170),
      noindex: true,
    },
    partnerTerms: "Partner terms (demo): 2.0% of agreed value on registration; payout within 30 days of builder confirmation. Synthetic.",
    privateNotes: "Internal (demo): inventory refreshed weekly by the builder sales office. Synthetic.",
  });
}

async function seedProject(p: DemoProject, index: number, builderId: string, createdById: string, amenityIds: Map<string, string>) {
  const slug = slugify(p.name);
  writeDemoMedia(slug, p, STORAGE_ROOT);
  if (await db.project.findUnique({ where: { slug } })) return false;
  const now = new Date();
  const draft = buildDraft(p, builderId, slug, index, now);

  await db.$transaction(async (tx) => {
    const project = await tx.project.create({
      data: { builderId, status: "PUBLISHED", slug, draft, createdById, submittedById: createdById, publishedAt: now },
    });
    const version = await tx.projectVersion.create({
      data: { projectId: project.id, number: 1, status: "PUBLISHED", snapshot: draft, note: "Demo seed", createdById },
    });
    await tx.project.update({ where: { id: project.id }, data: { currentVersionId: version.id, publishedVersionId: version.id } });

    await tx.projectLocation.create({
      data: {
        projectId: project.id, city: p.city, locality: p.locality, state: p.state, pincode: p.pincode,
        addressLine: p.address, latitude: p.lat, longitude: p.lng, coordsVerified: true, landmarks: p.landmarks,
      },
    });

    const cfgIds: string[] = [];
    for (const c of draft.configurations) {
      const cfg = await tx.propertyConfiguration.create({
        data: {
          projectId: project.id, type: c.type, bedrooms: c.bedrooms, label: c.label, carpetAreaSqft: c.carpetAreaSqft,
          priceMinPaise: c.priceMinPaise === null ? null : BigInt(c.priceMinPaise),
          priceMaxPaise: c.priceMaxPaise === null ? null : BigInt(c.priceMaxPaise),
          priceUpdatedAt: now,
        },
      });
      cfgIds.push(cfg.id);
    }

    await tx.projectMedia.createMany({
      data: draft.media.map((m, i) => ({ projectId: project.id, kind: m.kind, storageKey: m.storageKey, alt: m.alt, isHero: m.isHero, sortOrder: i })),
    });
    await tx.projectAmenity.createMany({
      data: p.amenities.flatMap((n) => {
        const amenityId = amenityIds.get(n);
        return amenityId ? [{ projectId: project.id, amenityId }] : [];
      }),
    });

    const statuses = ["AVAILABLE", "AVAILABLE", "BOOKED", "AVAILABLE", "HOLD", "AVAILABLE", "BOOKED", "AVAILABLE", "UNAVAILABLE", "AVAILABLE", "AVAILABLE", "BOOKED"] as const;
    const towerCount = Math.min(p.towers, 2);
    let n = 0;
    for (let t = 0; t < towerCount; t++) {
      const letter = String.fromCharCode(65 + t);
      const tower = await tx.tower.create({ data: { projectId: project.id, name: `Tower ${letter}`, floorsCount: p.floors } });
      for (let f = 0; f < 6; f++) {
        const cfgIndex = n % p.cfgs.length;
        const cfg = p.cfgs[cfgIndex]!;
        const floorNo = 4 + f * 3;
        const floor = await tx.floor.create({ data: { towerId: tower.id, number: floorNo } });
        const price = BigInt(crToPaise(cfg.minCr + ((cfg.maxCr - cfg.minCr) * f) / 6));
        const unit = await tx.unit.create({
          data: {
            projectId: project.id, towerId: tower.id, floorId: floor.id, configurationId: cfgIds[cfgIndex],
            code: `${letter}-${floorNo}0${(n % 4) + 1}`, status: statuses[n % statuses.length]!, pricePaise: price, statusSource: "demo-seed",
          },
        });
        await tx.priceHistory.create({ data: { unitId: unit.id, pricePaise: price } });
        n++;
      }
    }
  });
  return true;
}

async function main() {
  if (process.env.APP_ENV === "production") throw new Error("Refusing to seed: APP_ENV=production");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");

  const usingDefault = !process.env.SEED_PASSWORD;
  const password = process.env.SEED_PASSWORD ?? DEFAULT_PASSWORD;
  if (password.length < 12) throw new Error("SEED_PASSWORD must be at least 12 characters");
  const passwordHash = await hashPassword(password);

  const removed = await db.project.deleteMany({ where: { slug: { startsWith: "demo-" } } });
  if (removed.count) console.info(`Removed ${removed.count} earlier placeholder projects.`);

  const epc = await db.organization.upsert({
    where: { slug: "epc" }, update: {}, create: { type: "BROKERAGE", name: "ElitePropConnect", slug: "epc" },
  });

  const builderIds = new Map<string, { orgId: string; builderId: string }>();
  for (const [i, b] of BUILDERS.entries()) {
    let org = await db.organization.findUnique({ where: { slug: b.slug } });
    if (!org && i === 0) {
      const legacy = await db.organization.findUnique({ where: { slug: "demo-builder" } });
      if (legacy) {
        org = await db.organization.update({ where: { id: legacy.id }, data: { slug: b.slug, name: b.name } });
        await db.builderProfile.updateMany({ where: { organizationId: legacy.id }, data: { slug: b.slug, name: b.name } });
      }
    }
    org ??= await db.organization.create({ data: { type: "BUILDER", name: b.name, slug: b.slug } });
    const profile = await db.builderProfile.upsert({
      where: { organizationId: org.id },
      update: { description: b.description, website: b.website },
      create: {
        organizationId: org.id, name: b.name, slug: b.slug, description: b.description, website: b.website,
        reraNumber: `DEMO-B${String(i + 1).padStart(3, "0")}`,
      },
    });
    if ((await db.builderContact.count({ where: { builderId: profile.id } })) === 0) {
      await db.builderContact.createMany({ data: b.contacts.map((c) => ({ builderId: profile.id, ...c })) });
    }
    builderIds.set(b.key, { orgId: org.id, builderId: profile.id });
  }

  const orgIds = { epc: epc.id, halcyon: builderIds.get("halcyon")!.orgId } as const;
  const users = new Map<string, string>();
  for (const s of STAFF) users.set(s.email, (await ensureUser(s, passwordHash, s.org ? orgIds[s.org] : null)).id);

  const partnerUser = await ensureUser(
    { email: "partner@epc.test", name: "Priya Nair", role: "CHANNEL_PARTNER", org: null }, passwordHash, null,
  );
  await db.partnerProfile.upsert({
    where: { userId: partnerUser.id }, update: { companyName: "Nair & Co. Realty Advisors", contactName: "Priya Nair" },
    create: {
      userId: partnerUser.id, companyName: "Nair & Co. Realty Advisors", contactName: "Priya Nair", phone: "+919800000001",
      city: "Mumbai", serviceRegions: ["Mumbai", "Pune"], reraNumber: "DEMO-A0001", status: "APPROVED",
      referralCode: "DEMO-PARTNER", consentAt: new Date(), reviewedAt: new Date(),
    },
  });

  const amenityIds = new Map<string, string>();
  for (const [name, category] of AMENITIES) {
    const a = await db.amenity.upsert({ where: { name }, update: {}, create: { name, category } });
    amenityIds.set(name, a.id);
  }

  const editorId = users.get("editor@epc.test")!;
  let created = 0;
  for (const [i, p] of DEMO_PROJECTS.entries()) {
    if (await seedProject(p, i, builderIds.get(p.builder)!.builderId, editorId, amenityIds)) created++;
  }

  const crm = await seedCrm(users);
  console.info(`Seed complete: ${STAFF.length + 1} users, ${BUILDERS.length} builders, ${created} new projects (${DEMO_PROJECTS.length - created} already present), ${crm} demo leads.`);
  console.info(`Demo logins (${STAFF.map((s) => s.email).join(", ")}, partner@epc.test)`);
  console.info(usingDefault ? `Password (dev-only default): ${DEFAULT_PASSWORD}` : "Password: value of SEED_PASSWORD");
  console.info("Staff MFA: set REQUIRE_STAFF_MFA=false in your local .env to use staff logins without enrolment.");
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
