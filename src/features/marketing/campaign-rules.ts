import { z } from "zod";
import { sameOrigin } from "./utm";

export type CampaignStatusValue = "DRAFT" | "IN_REVIEW" | "APPROVED" | "ACTIVE" | "PAUSED" | "ENDED";

export const CAMPAIGN_TRANSITIONS: Record<CampaignStatusValue, CampaignStatusValue[]> = {
  DRAFT: ["IN_REVIEW"],
  IN_REVIEW: ["APPROVED", "DRAFT"],
  APPROVED: ["ACTIVE", "DRAFT"],
  ACTIVE: ["PAUSED", "ENDED"],
  PAUSED: ["ACTIVE", "ENDED"],
  ENDED: [],
};
export const canTransitionCampaign = (from: CampaignStatusValue, to: CampaignStatusValue) => CAMPAIGN_TRANSITIONS[from].includes(to);

/** Meta special ad category rules for housing restrict location targeting to a minimum radius around a place. */
export const META_HOUSING_MIN_RADIUS_KM = 25;
export const META_HOUSING_MAX_RADIUS_KM = 80;

const short = (max: number) => z.string().trim().min(1).max(max);

/**
 * Targeting is deliberately minimal: location, language and (search only) keywords.
 * `.strict()` rejects age, gender, postcode, interest or any other audience field, which housing ad policies do not permit.
 */
export const locationSchema = z.object({
  city: short(80),
  state: short(80),
  radiusKm: z.number().int().min(1).max(500).nullable().default(null),
});

export const targetingSchema = z
  .object({
    locations: z.array(locationSchema).min(1, "Add at least one location").max(10),
    languages: z.array(z.string().regex(/^[a-z]{2}$/)).max(5).default([]),
    keywords: z.array(short(80)).max(30).default([]),
  })
  .strict();
export type Targeting = z.infer<typeof targetingSchema>;

export const adSchema = z.object({
  headline: short(90),
  body: short(300),
  creativeId: z.string().min(1).nullable().default(null),
});

export const CAMPAIGN_OBJECTIVES = { LEADS: "Lead generation", TRAFFIC: "Website traffic", AWARENESS: "Awareness" } as const;

export const campaignInputSchema = z.object({
  platform: z.enum(["META", "GOOGLE"]),
  name: short(120),
  objective: z.enum(["LEADS", "TRAFFIC", "AWARENESS"]),
  projectId: z.string().min(1),
  destinationUrl: z.string().trim().url().max(500),
  dailyBudgetPaise: z.number().int().min(10_000, "Daily budget must be at least INR 100").max(10_000_000_000),
  spendCapPaise: z.number().int().min(10_000).max(1_000_000_000_000),
  currency: z.literal("INR").default("INR"),
  startsAt: z.string().datetime().nullable().default(null),
  endsAt: z.string().datetime().nullable().default(null),
  targeting: targetingSchema,
  ads: z.array(adSchema).min(1).max(6),
});
export type CampaignInput = z.infer<typeof campaignInputSchema>;

export type RuleIssue = { field: string; message: string };

/** Cross-field and platform rules. Returns every problem so the wizard can show them together. */
export function validateCampaign(input: CampaignInput, ctx: { siteOrigin: string; now: Date }): RuleIssue[] {
  const issues: RuleIssue[] = [];
  if (!sameOrigin(input.destinationUrl, ctx.siteOrigin)) issues.push({ field: "destinationUrl", message: `The destination must be a page on ${new URL(ctx.siteOrigin).host}.` });
  if (input.spendCapPaise < input.dailyBudgetPaise) issues.push({ field: "spendCapPaise", message: "The spend cap cannot be lower than the daily budget." });
  const start = input.startsAt ? Date.parse(input.startsAt) : null;
  const end = input.endsAt ? Date.parse(input.endsAt) : null;
  if (end !== null && end <= ctx.now.getTime()) issues.push({ field: "endsAt", message: "The end date must be in the future." });
  if (start !== null && end !== null && end <= start) issues.push({ field: "endsAt", message: "The end date must be after the start date." });
  if (input.platform === "META") {
    if (input.targeting.keywords.length) issues.push({ field: "targeting.keywords", message: "Keywords apply to search campaigns only." });
    input.targeting.locations.forEach((l, i) => {
      if (l.radiusKm === null || l.radiusKm < META_HOUSING_MIN_RADIUS_KM || l.radiusKm > META_HOUSING_MAX_RADIUS_KM)
        issues.push({ field: `targeting.locations.${i}.radiusKm`, message: `Housing ads must target a radius of ${META_HOUSING_MIN_RADIUS_KM} to ${META_HOUSING_MAX_RADIUS_KM} km around a city.` });
    });
    input.ads.forEach((a, i) => {
      if (a.headline.length > 40) issues.push({ field: `ads.${i}.headline`, message: "Meta headlines should be 40 characters or fewer." });
    });
  } else {
    if (input.objective === "LEADS") issues.push({ field: "objective", message: "Google search drafts support Traffic or Awareness. Leads arrive through the website form." });
    if (input.targeting.keywords.length === 0) issues.push({ field: "targeting.keywords", message: "Add at least one keyword for a search campaign." });
    if (input.ads.length < 3) issues.push({ field: "ads", message: "A responsive search ad needs at least 3 headline and description pairs." });
    input.ads.forEach((a, i) => {
      if (a.headline.length > 30) issues.push({ field: `ads.${i}.headline`, message: "Google headlines are limited to 30 characters." });
      if (a.body.length > 90) issues.push({ field: `ads.${i}.body`, message: "Google descriptions are limited to 90 characters." });
    });
  }
  return issues;
}

export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatusValue, string> = {
  DRAFT: "Draft",
  IN_REVIEW: "In review",
  APPROVED: "Approved",
  ACTIVE: "Active",
  PAUSED: "Paused",
  ENDED: "Ended",
};
