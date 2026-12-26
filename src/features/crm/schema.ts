import { z } from "zod";
import { normaliseEmail, normalisePhone } from "./contact-key";

export const LEAD_CONSENT_VERSION = "lead-consent-2026-12-v1";
export const LEAD_CONSENT_TEXT =
  "I confirm this person has agreed to be contacted by ElitePropConnect and the builders of the selected projects by phone, WhatsApp or email about these properties, and that their details may be shared with those builders for this purpose.";

const text = (max: number) => z.string().trim().max(max);

export const TIMELINES = ["IMMEDIATE", "3M", "6M", "12M", "EXPLORING"] as const;
export const TIMELINE_LABEL: Record<(typeof TIMELINES)[number], string> = {
  IMMEDIATE: "Immediately",
  "3M": "Within 3 months",
  "6M": "Within 6 months",
  "12M": "Within 12 months",
  EXPLORING: "Just exploring",
};

export const leadPreferencesSchema = z.object({
  budgetMinPaise: z.number().int().nonnegative().max(10_000_000_000_000).nullable().default(null),
  budgetMaxPaise: z.number().int().nonnegative().max(10_000_000_000_000).nullable().default(null),
  bedrooms: z.array(z.number().int().min(0).max(12)).max(6).default([]),
  propertyTypes: z.array(z.enum(["APARTMENT", "VILLA", "PENTHOUSE", "PLOT", "COMMERCIAL", "TOWNSHIP"])).max(6).default([]),
  locality: text(120).default(""),
  timeline: z.enum(TIMELINES).nullable().default(null),
});
export type LeadPreferences = z.infer<typeof leadPreferencesSchema>;

export const createLeadSchema = z
  .object({
    name: text(120).min(2, "Enter the lead's name"),
    phone: text(24).default(""),
    email: text(254).default(""),
    preferences: leadPreferencesSchema.default(() => leadPreferencesSchema.parse({})),
    projectIds: z.array(z.string().min(1)).max(5).default([]),
    notes: text(1000).default(""),
    consent: z.literal(true, { error: "Consent is required before registering a lead" }),
    consentTextVersion: z.literal(LEAD_CONSENT_VERSION, { error: "Consent text is out of date. Reload the form." }),
  })
  .superRefine((v, ctx) => {
    const phone = normalisePhone(v.phone);
    const email = normaliseEmail(v.email);
    if (v.phone && !phone) ctx.addIssue({ code: "custom", path: ["phone"], message: "Enter a valid phone number" });
    if (v.email && !email) ctx.addIssue({ code: "custom", path: ["email"], message: "Enter a valid email address" });
    if (!phone && !email) ctx.addIssue({ code: "custom", path: ["phone"], message: "Provide a phone number or an email address" });
    const { budgetMinPaise: lo, budgetMaxPaise: hi } = v.preferences;
    if (lo !== null && hi !== null && lo > hi) {
      ctx.addIssue({ code: "custom", path: ["preferences", "budgetMaxPaise"], message: "Maximum budget must be at least the minimum" });
    }
  });
export type CreateLeadInput = z.infer<typeof createLeadSchema>;

export const statusChangeSchema = z
  .object({
    status: z.enum(["NEW", "CONTACTED", "QUALIFIED", "SITE_VISIT", "NEGOTIATION", "BOOKED", "LOST"]),
    reason: text(500).default(""),
  })
  .refine((v) => v.status !== "LOST" || v.reason.length >= 3, { path: ["reason"], message: "A reason is required when marking a lead as lost" });

export const activitySchema = z.object({
  kind: z.enum(["partner_note", "partner_call", "partner_whatsapp", "partner_meeting"]),
  body: text(1000).min(1, "Write a note"),
});

export const duplicateDisputeSchema = z.object({
  phone: text(24).default(""),
  email: text(254).default(""),
  note: text(500).default(""),
});

/** Activity kinds a partner may read. Anything else (e.g. internal staff notes) is never returned to partners. */
export const PARTNER_VISIBLE_ACTIVITY_KINDS = ["created", "status", "partner_note", "partner_call", "partner_whatsapp", "partner_meeting", "visit"];
