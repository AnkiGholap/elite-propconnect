import { z } from "zod";

export const TRIGGERS = ["BOOKING", "AGREEMENT", "MILESTONE"] as const;
export type Trigger = (typeof TRIGGERS)[number];
export const TRIGGER_LABEL: Record<Trigger, string> = { BOOKING: "On booking confirmation", AGREEMENT: "On agreement for sale", MILESTONE: "On construction milestones" };

export const milestoneSchema = z.object({ name: z.string().trim().min(1).max(80), shareBps: z.number().int().min(1).max(10_000) });
export const milestonesSchema = z
  .array(milestoneSchema)
  .min(1)
  .max(12)
  .refine((m) => m.reduce((n, x) => n + x.shareBps, 0) === 10_000, "Milestone shares must add up to 100%");
export type Milestone = z.output<typeof milestoneSchema>;

const versionFields = {
  rateBps: z.number().int().min(1).max(5_000),
  trigger: z.enum(TRIGGERS),
  milestones: milestonesSchema.optional(),
  effectiveFrom: z.iso.datetime({ offset: true }).transform((s) => new Date(s)).optional(),
};

const refineMilestones = <T extends { trigger: Trigger; milestones?: unknown }>(v: T, ctx: z.RefinementCtx) => {
  if (v.trigger === "MILESTONE" && !v.milestones) ctx.addIssue({ code: "custom", path: ["milestones"], message: "Milestones are required for a milestone trigger" });
  if (v.trigger !== "MILESTONE" && v.milestones) ctx.addIssue({ code: "custom", path: ["milestones"], message: "Milestones apply only to a milestone trigger" });
};

export const ruleVersionSchema = z.object(versionFields).superRefine(refineMilestones);
export const ruleCreateSchema = z.object({ projectId: z.string().min(1).max(40), name: z.string().trim().min(3).max(120), ...versionFields }).superRefine(refineMilestones);

export const ruleActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add_version"), ...versionFields }).superRefine(refineMilestones),
  z.object({ action: z.literal("approve_version"), versionId: z.string().min(1).max(40) }),
  z.object({ action: z.literal("enable") }),
  z.object({ action: z.literal("disable") }),
]);

const note = z.string().trim().max(500).optional();
export const claimActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("submit") }),
  z.object({ action: z.literal("approve"), note }),
  z.object({ action: z.literal("reject"), reason: z.string().trim().min(3).max(500) }),
  z.object({ action: z.literal("invoice"), number: z.string().trim().min(1).max(60) }),
  z.object({ action: z.literal("reverse"), reason: z.string().trim().min(3).max(500) }),
  z.object({ action: z.literal("adjust"), deltaPaise: z.number().int().refine((n) => n !== 0, "Adjustment cannot be zero"), note: z.string().trim().min(3).max(500) }),
  z.object({ action: z.literal("trigger_met"), milestone: z.string().trim().max(80).optional(), note }),
]);

export const payoutSchema = z.object({
  claimId: z.string().min(1).max(40),
  amountPaise: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  reference: z.string().trim().min(3).max(120),
  paidAt: z.iso.datetime({ offset: true }).transform((s) => new Date(s)),
});

export const DEFAULT_TAX_BPS = 0;
