import { describe, expect, it } from "vitest";
import { campaignInputSchema, targetingSchema, validateCampaign, type CampaignInput } from "@/features/marketing/campaign-rules";
import { checkSchedule, derivePostStatus } from "@/features/marketing/post-state";
import { detectStale, type ProjectFacts } from "@/features/marketing/facts";
import { generateContent } from "@/features/marketing/template";
import { sameOrigin, withUtm } from "@/features/marketing/utm";
import { readImageSize } from "@/features/marketing/image";
import { summariseStatus } from "@/server/integrations/provider";
import { decimalToMinor } from "@/server/integrations/meta/graph";

const facts = (over: Partial<ProjectFacts> = {}): ProjectFacts => ({
  projectId: "p1",
  projectVersionId: "v1",
  versionNumber: 1,
  slug: "azure-heights",
  name: "Azure Heights",
  builderName: "Test Builder",
  tagline: "Living above the lake",
  city: "Pune",
  locality: "Baner",
  constructionStatus: "NEW_LAUNCH",
  possessionDate: "2028-03",
  priceMinPaise: 9_500_000_00,
  priceMaxPaise: 15_000_000_00,
  reraNumber: "P52100000001",
  reraAuthority: "MahaRERA",
  reraDisclaimer: "Registered under RERA.",
  pricingDisclaimer: "Prices are indicative.",
  configurations: ["2 BHK", "3 BHK"],
  amenities: ["Clubhouse", "Pool"],
  media: [],
  ...over,
});

const base = (over: Partial<CampaignInput> = {}): CampaignInput =>
  campaignInputSchema.parse({
    platform: "META",
    name: "Launch",
    objective: "LEADS",
    projectId: "p1",
    destinationUrl: "https://elitepropconnect.example/projects/azure-heights",
    dailyBudgetPaise: 500_000,
    spendCapPaise: 5_000_000,
    targeting: { locations: [{ city: "Pune", state: "Maharashtra", radiusKm: 30 }] },
    ads: [{ headline: "Azure Heights", body: "2 and 3 BHK in Baner" }],
    ...over,
  });
const ctx = { siteOrigin: "https://elitepropconnect.example", now: new Date("2026-12-26T00:00:00Z") };

describe("housing-safe campaign targeting", () => {
  it("has no field for age, gender, postcode or interests and rejects them", () => {
    for (const extra of [{ ageMin: 25 }, { gender: "F" }, { zip: "411045" }, { pincode: "411045" }, { interests: ["x"] }]) {
      expect(targetingSchema.safeParse({ locations: [{ city: "Pune", state: "MH", radiusKm: 30 }], ...extra }).success).toBe(false);
    }
    expect(Object.keys(targetingSchema.shape).sort()).toEqual(["keywords", "languages", "locations"]);
  });
  it("requires the Meta housing radius band", () => {
    expect(validateCampaign(base(), ctx)).toEqual([]);
    expect(validateCampaign(base({ targeting: { locations: [{ city: "Pune", state: "MH", radiusKm: 10 }], languages: [], keywords: [] } }), ctx).map((i) => i.field)).toContain("targeting.locations.0.radiusKm");
    expect(validateCampaign(base({ targeting: { locations: [{ city: "Pune", state: "MH", radiusKm: null }], languages: [], keywords: [] } }), ctx)).not.toEqual([]);
  });
  it("validates the destination against the site origin only", () => {
    expect(validateCampaign(base({ destinationUrl: "https://evil.example/projects/x" }), ctx).map((i) => i.field)).toContain("destinationUrl");
    expect(validateCampaign(base({ destinationUrl: "https://elitepropconnect.example.evil.com/x" }), ctx).map((i) => i.field)).toContain("destinationUrl");
    expect(sameOrigin("https://user:pw@elitepropconnect.example/x", ctx.siteOrigin)).toBe(false);
    expect(sameOrigin("javascript:alert(1)", ctx.siteOrigin)).toBe(false);
  });
  it("enforces the spend cap and date rules", () => {
    expect(validateCampaign(base({ spendCapPaise: 20_000 }), ctx).map((i) => i.field)).toContain("spendCapPaise");
    expect(validateCampaign(base({ endsAt: "2026-12-01T00:00:00Z" }), ctx).map((i) => i.field)).toContain("endsAt");
  });
  it("applies Google search rules", () => {
    const g = base({ platform: "GOOGLE", objective: "TRAFFIC", targeting: { locations: [{ city: "Pune", state: "MH", radiusKm: null }], languages: [], keywords: [] } });
    expect(validateCampaign(g, ctx).map((i) => i.field)).toEqual(expect.arrayContaining(["targeting.keywords", "ads"]));
  });
});

describe("post scheduling and state", () => {
  const now = new Date("2026-12-26T10:00:00Z");
  const at = (m: number) => new Date(now.getTime() + m * 60_000);
  it("refuses the past, stale and unapproved posts", () => {
    expect(checkSchedule({ at: at(-5), now, status: "APPROVED", staleReason: null, reschedule: false })).toMatchObject({ ok: false, code: "past" });
    expect(checkSchedule({ at: at(60), now, status: "STALE", staleReason: "x", reschedule: false })).toMatchObject({ ok: false, code: "stale" });
    expect(checkSchedule({ at: at(60), now, status: "DRAFT", staleReason: null, reschedule: false })).toMatchObject({ ok: false, code: "unapproved" });
    expect(checkSchedule({ at: at(60), now, status: "APPROVED", staleReason: null, reschedule: false })).toEqual({ ok: true });
    expect(checkSchedule({ at: at(60), now, status: "APPROVED", staleReason: null, reschedule: true })).toMatchObject({ ok: false });
  });
  it("derives the post status from channel rows", () => {
    expect(derivePostStatus([{ status: "PUBLISHED" }, { status: "PUBLISHED" }])).toBe("PUBLISHED");
    expect(derivePostStatus([{ status: "PUBLISHED" }, { status: "FAILED" }])).toBe("FAILED");
    expect(derivePostStatus([{ status: "PUBLISHING" }, { status: "FAILED" }])).toBe("PUBLISHING");
    expect(derivePostStatus([{ status: "SCHEDULED" }, { status: "FAILED" }])).toBe("SCHEDULED");
  });
});

describe("stale detection and content templates", () => {
  it("flags a changed version with the specific facts that changed", () => {
    expect(detectStale(facts(), facts())).toEqual({ stale: false });
    const v = detectStale(facts(), facts({ projectVersionId: "v2", versionNumber: 2, priceMinPaise: 10_000_000_00, reraNumber: "P99" }));
    expect(v.stale).toBe(true);
    if (v.stale) expect(v.reason).toMatch(/starting price.*RERA number|RERA number/);
    expect(detectStale(facts(), null)).toMatchObject({ stale: true });
  });
  it("generates deterministic copy from facts only, with UTM tags and disclaimers", () => {
    const input = { facts: facts(), objective: "SITE_VISIT" as const, locale: "en-IN" as const, format: "1080x1350" as const, siteOrigin: "https://elitepropconnect.example", utmSource: "instagram", utmMedium: "organic_social", creativeKey: "c1" };
    const a = generateContent(input);
    expect(generateContent(input)).toEqual(a);
    expect(a.caption).toContain("MahaRERA");
    expect(a.caption).toContain("Prices are indicative.");
    expect(a.landingUrl).toContain("utm_campaign=post_c1");
    expect(a.caption).toContain("₹");
    expect(generateContent({ ...input, facts: facts({ priceMinPaise: null, reraNumber: null }) }).warnings).toHaveLength(2);
    expect(generateContent({ ...input, facts: facts({ priceMinPaise: null }) }).caption).not.toMatch(/Starting/);
  });
  it("replaces existing UTM values", () => {
    expect(withUtm("https://x.example/p?utm_source=old&a=1", { source: "s", medium: "m", campaign: "c" })).toBe("https://x.example/p?a=1&utm_source=s&utm_medium=m&utm_campaign=c");
  });
});

describe("images, money and honest provider status", () => {
  it("reads PNG dimensions and rejects junk", () => {
    const png = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
    png.writeUInt32BE(1080, 16);
    png.writeUInt32BE(1350, 20);
    expect(readImageSize(png)).toEqual({ width: 1080, height: 1350, type: "png" });
    expect(readImageSize(Buffer.from("hello world, not an image"))).toBeNull();
  });
  it("converts provider decimals to paise without float error", () => {
    expect(decimalToMinor("1234.5")).toBe(123450);
    expect(decimalToMinor("0.29")).toBe(29);
    expect(decimalToMinor(undefined)).toBe(0);
  });
  it("reports NOT_CONFIGURED with the missing variables, then walks up to CONNECTED", () => {
    const common = { provider: "meta" as const, health: null, needsAccount: true, requiredScopes: ["a"] };
    expect(summariseStatus({ ...common, missingEnv: ["META_APP_ID"], connections: [] })).toMatchObject({ status: "NOT_CONFIGURED", reason: expect.stringContaining("META_APP_ID") });
    expect(summariseStatus({ ...common, missingEnv: [], connections: [] }).status).toBe("CONFIGURED");
    const conn = { id: "1", channel: "INSTAGRAM", externalId: "x", accountLabel: "ig", scopes: ["a"], status: "CONNECTED" as const, tokenExpiresAt: null };
    expect(summariseStatus({ ...common, missingEnv: [], connections: [conn] }).status).toBe("CONNECTED");
    expect(summariseStatus({ ...common, missingEnv: [], connections: [{ ...conn, scopes: [] }] }).status).toBe("PERMISSION_LIMITED");
    expect(summariseStatus({ ...common, missingEnv: [], connections: [{ ...conn, tokenExpiresAt: new Date(Date.now() - 1000) }] }).status).toBe("ACTION_REQUIRED");
  });
});
