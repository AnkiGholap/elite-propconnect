import { z } from "zod";

const t = (max: number) => z.string().trim().max(max);
const optional = (max: number) => t(max).transform((v) => (v === "" ? null : v)).nullable().default(null);

export const EVIDENCE_PREFIX = "private/builder-evidence/";
export const LOGO_PREFIX = "public/builder-logos/";

export const contactSchema = z.object({
  name: t(120).min(1, "Name is required"),
  role: optional(80),
  email: t(200).email("Enter a valid email").or(z.literal("")).transform((v) => (v === "" ? null : v)).nullable().default(null),
  phone: t(30).regex(/^[0-9+()\-\s]{6,30}$/, "Enter a valid phone number").or(z.literal("")).transform((v) => (v === "" ? null : v)).nullable().default(null),
});

export const builderInputSchema = z.object({
  name: t(140).min(2, "Name must be at least 2 characters"),
  description: optional(2000),
  website: t(200)
    .refine((v) => v === "" || /^https?:\/\/[^\s]+$/i.test(v), "Use a full http(s) URL")
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .default(null),
  reraNumber: optional(60),
  logoKey: z.string().max(300).startsWith(LOGO_PREFIX).nullable().default(null),
  authorizationEvidenceKey: z.string().max(300).startsWith(EVIDENCE_PREFIX).nullable().default(null),
});
export type BuilderInput = z.infer<typeof builderInputSchema>;

export const builderCreateSchema = builderInputSchema.extend({ contacts: z.array(contactSchema).max(20).default([]) });
export type BuilderCreateInput = z.infer<typeof builderCreateSchema>;
export type ContactInput = z.infer<typeof contactSchema>;
