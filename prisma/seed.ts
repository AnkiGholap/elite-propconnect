import { hashPassword } from "better-auth/crypto";
import { db } from "@/server/db";
import type { RoleKey } from "@/generated/prisma/enums";
import { projectDraftSchema, slugify, type ProjectDraft } from "@/features/projects/schema";

const DEFAULT_PASSWORD = "Epc-Local-Dev-Only-Passw0rd!2026";

type UserSeed = { email: string; name: string; role: RoleKey; org: "epc" | "demo-builder" | null };

const STAFF: UserSeed[] = [
  { email: "admin@epc.test", name: "Demo Super Admin", role: "SUPER_ADMIN", org: "epc" },
  { email: "ops@epc.test", name: "Demo Operations Admin", role: "OPERATIONS_ADMIN", org: "epc" },
  { email: "editor@epc.test", name: "Demo Project Editor", role: "PROJECT_EDITOR", org: "epc" },
  { email: "sales.mgr@epc.test", name: "Demo Sales Manager", role: "SALES_MANAGER", org: "epc" },
  { email: "sales.exec@epc.test", name: "Demo Sales Executive", role: "SALES_EXECUTIVE", org: "epc" },
  { email: "marketing.mgr@epc.test", name: "Demo Marketing Manager", role: "MARKETING_MANAGER", org: "epc" },
  { email: "marketing.ed@epc.test", name: "Demo Marketing Editor", role: "MARKETING_EDITOR", org: "epc" },
  { email: "finance@epc.test", name: "Demo Finance Approver", role: "FINANCE_APPROVER", org: "epc" },
  { email: "builder@epc.test", name: "Demo Builder User", role: "BUILDER_USER", org: "demo-builder" },
];

const AMENITIES: [string, string][] = [
  ["Clubhouse", "Lifestyle"], ["Swimming pool", "Sports"], ["Gymnasium", "Sports"], ["Children's play area", "Family"],
  ["Landscaped gardens", "Outdoors"], ["Jogging track", "Sports"], ["Co-working lounge", "Work"], ["Indoor games room", "Lifestyle"],
  ["24x7 security", "Safety"], ["Power backup", "Utilities"], ["EV charging", "Utilities"], ["Rainwater harvesting", "Sustainability"],
  ["Multipurpose hall", "Lifestyle"], ["Senior citizens' corner", "Family"], ["Covered parking", "Utilities"],
];

type Cfg = { type: "APARTMENT" | "VILLA" | "PENTHOUSE"; bedrooms: number; label: string; area: number; minCr: number; maxCr: number };
type ProjectSeed = {
  name: string; city: string; state: string; locality: string; pincode: string; lat: number; lng: number;
  status: "UPCOMING" | "NEW_LAUNCH" | "UNDER_CONSTRUCTION" | "READY_TO_MOVE"; possession: string | null; acres: number;
  cfgs: Cfg[]; amenities: string[]; landmarks: { name: string; distanceKm: number }[]; authority: string;
};

const MH = "MahaRERA (demo)";
const KA = "K-RERA (demo)";
const PROJECTS: ProjectSeed[] = [
  {
    name: "Demo Lakeview Residences", city: "Mumbai", state: "Maharashtra", locality: "Powai", pincode: "400076", lat: 19.1176, lng: 72.906,
    status: "UNDER_CONSTRUCTION", possession: "2028-06", acres: 3.2, authority: MH,
    cfgs: [
      { type: "APARTMENT", bedrooms: 2, label: "2 BHK", area: 720, minCr: 2.1, maxCr: 2.6 },
      { type: "APARTMENT", bedrooms: 3, label: "3 BHK", area: 1020, minCr: 3.2, maxCr: 3.9 },
    ],
    amenities: ["Clubhouse", "Swimming pool", "Gymnasium", "Landscaped gardens", "24x7 security", "Covered parking"],
    landmarks: [{ name: "Demo Metro Station", distanceKm: 1.4 }, { name: "Demo City Hospital", distanceKm: 2.1 }],
  },
  {
    name: "Demo Seaside Towers", city: "Mumbai", state: "Maharashtra", locality: "Worli", pincode: "400018", lat: 19.0176, lng: 72.818,
    status: "NEW_LAUNCH", possession: "2029-12", acres: 1.8, authority: MH,
    cfgs: [
      { type: "APARTMENT", bedrooms: 3, label: "3 BHK", area: 1350, minCr: 6.5, maxCr: 7.8 },
      { type: "PENTHOUSE", bedrooms: 4, label: "4 BHK Sky Residence", area: 2400, minCr: 14, maxCr: 18 },
    ],
    amenities: ["Clubhouse", "Swimming pool", "Gymnasium", "Co-working lounge", "EV charging", "24x7 security"],
    landmarks: [{ name: "Demo Sea Link", distanceKm: 1.1 }, { name: "Demo Business District", distanceKm: 3.5 }],
  },
  {
    name: "Demo Garden Court", city: "Mumbai", state: "Maharashtra", locality: "Andheri West", pincode: "400053", lat: 19.1364, lng: 72.8296,
    status: "READY_TO_MOVE", possession: null, acres: 1.1, authority: MH,
    cfgs: [
      { type: "APARTMENT", bedrooms: 1, label: "1 BHK", area: 480, minCr: 1.3, maxCr: 1.6 },
      { type: "APARTMENT", bedrooms: 2, label: "2 BHK", area: 690, minCr: 2.0, maxCr: 2.4 },
    ],
    amenities: ["Children's play area", "Landscaped gardens", "24x7 security", "Power backup", "Covered parking", "Senior citizens' corner"],
    landmarks: [{ name: "Demo Metro Station", distanceKm: 0.8 }, { name: "Demo Shopping Centre", distanceKm: 1.2 }],
  },
  {
    name: "Demo Riverside Enclave", city: "Pune", state: "Maharashtra", locality: "Baner", pincode: "411045", lat: 18.559, lng: 73.7868,
    status: "UNDER_CONSTRUCTION", possession: "2027-12", acres: 5.4, authority: MH,
    cfgs: [
      { type: "APARTMENT", bedrooms: 2, label: "2 BHK", area: 860, minCr: 1.1, maxCr: 1.4 },
      { type: "APARTMENT", bedrooms: 3, label: "3 BHK", area: 1180, minCr: 1.6, maxCr: 2.0 },
    ],
    amenities: ["Clubhouse", "Swimming pool", "Jogging track", "Indoor games room", "Rainwater harvesting", "Multipurpose hall"],
    landmarks: [{ name: "Demo Tech Park", distanceKm: 4.2 }, { name: "Demo International School", distanceKm: 1.6 }],
  },
  {
    name: "Demo Hilltop Villas", city: "Pune", state: "Maharashtra", locality: "Hinjewadi", pincode: "411057", lat: 18.5912, lng: 73.7389,
    status: "UPCOMING", possession: "2030-03", acres: 12, authority: MH,
    cfgs: [{ type: "VILLA", bedrooms: 4, label: "4 BHK Villa", area: 2650, minCr: 3.4, maxCr: 4.2 }],
    amenities: ["Clubhouse", "Landscaped gardens", "Jogging track", "EV charging", "Rainwater harvesting", "24x7 security"],
    landmarks: [{ name: "Demo IT Park Phase 1", distanceKm: 3.0 }, { name: "Demo Expressway Entry", distanceKm: 5.5 }],
  },
  {
    name: "Demo Orchard Heights", city: "Bengaluru", state: "Karnataka", locality: "Whitefield", pincode: "560066", lat: 12.9698, lng: 77.75,
    status: "UNDER_CONSTRUCTION", possession: "2028-03", acres: 6.5, authority: KA,
    cfgs: [
      { type: "APARTMENT", bedrooms: 2, label: "2 BHK", area: 1050, minCr: 1.3, maxCr: 1.6 },
      { type: "APARTMENT", bedrooms: 3, label: "3 BHK", area: 1480, minCr: 1.9, maxCr: 2.4 },
    ],
    amenities: ["Clubhouse", "Swimming pool", "Gymnasium", "Co-working lounge", "Children's play area", "Power backup"],
    landmarks: [{ name: "Demo Metro Terminus", distanceKm: 2.4 }, { name: "Demo Tech Campus", distanceKm: 3.1 }],
  },
  {
    name: "Demo Lakefront Greens", city: "Bengaluru", state: "Karnataka", locality: "Sarjapur Road", pincode: "560035", lat: 12.91, lng: 77.687,
    status: "NEW_LAUNCH", possession: "2029-06", acres: 8.2, authority: KA,
    cfgs: [
      { type: "APARTMENT", bedrooms: 2, label: "2 BHK", area: 1020, minCr: 1.2, maxCr: 1.5 },
      { type: "APARTMENT", bedrooms: 3, label: "3 BHK", area: 1400, minCr: 1.8, maxCr: 2.2 },
    ],
    amenities: ["Clubhouse", "Landscaped gardens", "Jogging track", "Indoor games room", "Rainwater harvesting", "Covered parking"],
    landmarks: [{ name: "Demo Outer Ring Road Junction", distanceKm: 3.8 }, { name: "Demo Lake Park", distanceKm: 0.9 }],
  },
  {
    name: "Demo Northgate Residency", city: "Bengaluru", state: "Karnataka", locality: "Hebbal", pincode: "560024", lat: 13.0358, lng: 77.597,
    status: "READY_TO_MOVE", possession: null, acres: 2.6, authority: KA,
    cfgs: [
      { type: "APARTMENT", bedrooms: 2, label: "2 BHK", area: 1100, minCr: 1.5, maxCr: 1.8 },
      { type: "APARTMENT", bedrooms: 3, label: "3 BHK", area: 1550, minCr: 2.2, maxCr: 2.7 },
    ],
    amenities: ["Swimming pool", "Gymnasium", "Multipurpose hall", "24x7 security", "Power backup", "Senior citizens' corner"],
    landmarks: [{ name: "Demo Flyover", distanceKm: 1.0 }, { name: "Demo Airport Road", distanceKm: 11 }],
  },
];

const crToPaise = (cr: number) => Math.round(cr * 10_000_000 * 100);

async function ensureUser(seed: UserSeed, passwordHash: string, orgId: string | null) {
  let user = await db.user.findUnique({ where: { email: seed.email } });
  if (!user) {
    user = await db.user.create({
      data: { email: seed.email, name: seed.name, emailVerified: true, twoFactorEnabled: false, active: true },
    });
    await db.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash } });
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

function buildDraft(p: ProjectSeed, builderId: string, slug: string, now: Date): ProjectDraft {
  return projectDraftSchema.parse({
    name: p.name,
    tagline: `Demo project in ${p.locality}, ${p.city}`,
    description: `Demo listing for development and testing only. ${p.name} is a synthetic project in ${p.locality}, ${p.city}. Nothing here describes a real development, builder, price or approval.`,
    builderId,
    constructionStatus: p.status,
    possessionDate: p.possession,
    totalAreaAcres: p.acres,
    location: {
      city: p.city, locality: p.locality, state: p.state, pincode: p.pincode, addressLine: `Demo address, ${p.locality}`,
      latitude: p.lat, longitude: p.lng, coordsVerified: true, landmarks: p.landmarks,
    },
    regulatory: {
      reraNumber: `DEMO-${String(PROJECTS.indexOf(p) + 1).padStart(4, "0")}`,
      reraAuthority: p.authority,
      reraEvidenceKey: null,
      disclaimer: "Demo registration number for development only. Not a real RERA registration.",
    },
    pricing: {
      disclaimer: "Demo prices for development only. Not an offer, quotation or claim about any real property.",
      updatedAt: now.toISOString(),
    },
    configurations: p.cfgs.map((c) => ({
      type: c.type, bedrooms: c.bedrooms, label: c.label, carpetAreaSqft: c.area,
      priceMinPaise: crToPaise(c.minCr), priceMaxPaise: crToPaise(c.maxCr),
    })),
    amenities: p.amenities,
    media: [
      { storageKey: `public/demo/${slug}-hero.svg`, kind: "ILLUSTRATION", alt: `Illustrative placeholder for ${p.name} (demo)`, isHero: true },
      { storageKey: `public/demo/${slug}-2.svg`, kind: "ILLUSTRATION", alt: `Illustrative interior placeholder for ${p.name} (demo)`, isHero: false },
    ],
    documents: [],
    seo: { title: `${p.name} in ${p.locality}, ${p.city}`.slice(0, 70), description: `Demo listing: ${p.cfgs.map((c) => c.label).join(", ")} in ${p.locality}, ${p.city}. Synthetic data.`.slice(0, 170), noindex: true },
    partnerTerms: "Demo partner terms. Synthetic.",
    privateNotes: "Demo internal notes. Synthetic.",
  });
}

async function seedProject(p: ProjectSeed, builderId: string, createdById: string, amenityIds: Map<string, string>) {
  const slug = slugify(p.name);
  if (await db.project.findUnique({ where: { slug } })) return false;
  const now = new Date();
  const draft = buildDraft(p, builderId, slug, now);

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
        addressLine: draft.location.addressLine, latitude: p.lat, longitude: p.lng, coordsVerified: true, landmarks: p.landmarks,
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

    const tower = await tx.tower.create({ data: { projectId: project.id, name: "Tower A", floorsCount: 12 } });
    const statuses = ["AVAILABLE", "AVAILABLE", "AVAILABLE", "HOLD", "BOOKED", "AVAILABLE"] as const;
    for (let i = 0; i < statuses.length; i++) {
      const cfgIndex = i % p.cfgs.length;
      const cfg = p.cfgs[cfgIndex]!;
      const floor = await tx.floor.upsert({
        where: { towerId_number: { towerId: tower.id, number: i + 2 } },
        update: {},
        create: { towerId: tower.id, number: i + 2 },
      });
      await tx.unit.create({
        data: {
          projectId: project.id, towerId: tower.id, floorId: floor.id, configurationId: cfgIds[cfgIndex],
          code: `A-${(i + 2) * 100 + 1}`, status: statuses[i]!, pricePaise: BigInt(crToPaise(cfg.minCr)), statusSource: "demo-seed",
        },
      });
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

  const epc = await db.organization.upsert({
    where: { slug: "epc" }, update: {}, create: { type: "BROKERAGE", name: "ElitePropConnect", slug: "epc" },
  });
  const builderOrg = await db.organization.upsert({
    where: { slug: "demo-builder" }, update: {}, create: { type: "BUILDER", name: "Demo Builder Group", slug: "demo-builder" },
  });
  const builder = await db.builderProfile.upsert({
    where: { organizationId: builderOrg.id }, update: {},
    create: {
      organizationId: builderOrg.id, name: "Demo Builder Group", slug: "demo-builder",
      description: "Synthetic builder for development and testing only.", reraNumber: "DEMO-B-0001",
    },
  });

  const orgIds = { epc: epc.id, "demo-builder": builderOrg.id } as const;
  const users = new Map<string, string>();
  for (const s of STAFF) users.set(s.email, (await ensureUser(s, passwordHash, s.org ? orgIds[s.org] : null)).id);

  const partnerUser = await ensureUser(
    { email: "partner@epc.test", name: "Demo Channel Partner", role: "CHANNEL_PARTNER", org: null }, passwordHash, null,
  );
  await db.partnerProfile.upsert({
    where: { userId: partnerUser.id }, update: {},
    create: {
      userId: partnerUser.id, companyName: "Demo Realty Partners", contactName: "Demo Channel Partner", phone: "+910000000001",
      city: "Mumbai", serviceRegions: ["Mumbai", "Pune"], reraNumber: "DEMO-P-0001", status: "APPROVED",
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
  for (const p of PROJECTS) if (await seedProject(p, builder.id, editorId, amenityIds)) created++;

  console.info(`Seed complete: ${STAFF.length + 1} users, ${created} new projects (${PROJECTS.length - created} already present).`);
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
