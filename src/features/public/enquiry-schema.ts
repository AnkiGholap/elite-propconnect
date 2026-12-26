import { z } from "zod";
import { normalizeEmail, normalizePhone } from "./contact-key";
import { PRIVACY_NOTICE_VERSION } from "./privacy";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

const attributionSchema = z
  .object({
    utm_source: optionalText(120),
    utm_medium: optionalText(120),
    utm_campaign: optionalText(160),
    utm_content: optionalText(160),
    utm_term: optionalText(160),
    gclid: optionalText(200),
    fbclid: optionalText(200),
    ref: optionalText(80),
    referrer: optionalText(300),
    landingPath: optionalText(300),
  })
  .partial()
  .default({});

const base = z.object({
  name: z.string().trim().min(2, "Enter your name").max(100),
  phone: optionalText(30),
  email: optionalText(254),
  message: optionalText(1000),
  projectSlug: optionalText(100),
  preferredBedrooms: z.coerce.number().int().min(0).max(12).optional(),
  budgetMaxPaise: z.coerce.number().int().min(0).max(10_000_000_000_000).optional(),
  consent: z.literal(true, { error: "Consent is required to submit this form" }),
  privacyVersion: z.string().refine((v) => v === PRIVACY_NOTICE_VERSION, "The privacy notice has changed. Reload the page and try again."),
  website: optionalText(200),
  attribution: attributionSchema,
});

function contactRefinement(v: { phone?: string; email?: string }, ctx: z.RefinementCtx) {
  const phone = normalizePhone(v.phone);
  const email = normalizeEmail(v.email);
  if (v.phone && !phone) ctx.addIssue({ code: "custom", path: ["phone"], message: "Enter a valid phone number" });
  if (v.email && !email) ctx.addIssue({ code: "custom", path: ["email"], message: "Enter a valid email address" });
  if (!v.phone && !v.email) ctx.addIssue({ code: "custom", path: ["phone"], message: "Provide a phone number or an email address" });
}

export const enquirySchema = base.superRefine(contactRefinement);

export const siteVisitSchema = base
  .extend({
    projectSlug: z.string().trim().min(1, "Select a project").max(100),
    preferredDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date")
      .refine((d) => {
        const t = Date.parse(`${d}T00:00:00+05:30`);
        return Number.isFinite(t) && t >= Date.now() - 24 * 3600_000 && t <= Date.now() + 120 * 24 * 3600_000;
      }, "Choose a date within the next 120 days"),
    preferredSlot: z.enum(["MORNING", "AFTERNOON", "EVENING"]),
  })
  .superRefine(contactRefinement);

export type EnquiryInput = z.infer<typeof enquirySchema>;
export type SiteVisitInput = z.infer<typeof siteVisitSchema>;
export type Attribution = z.infer<typeof attributionSchema>;
