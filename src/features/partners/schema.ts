import { z } from "zod";
import { normalisePhone } from "@/features/crm/contact-key";

const text = (max: number) => z.string().trim().max(max);

export const CURRENT_AGREEMENT_VERSION = "partner-agreement-2026-12-draft-1";
export const KYC_DOC_TYPES = ["PAN", "GST", "RERA_CERTIFICATE", "BUSINESS_PROOF", "CANCELLED_CHEQUE"] as const;
export const KYC_DOC_LABEL: Record<(typeof KYC_DOC_TYPES)[number], string> = {
  PAN: "PAN card",
  GST: "GST certificate",
  RERA_CERTIFICATE: "RERA registration certificate",
  BUSINESS_PROOF: "Business address proof",
  CANCELLED_CHEQUE: "Cancelled cheque",
};
export const KYC_MAX_BYTES = 5 * 1024 * 1024;
export const KYC_MAX_DOCS = 10;
export const KYC_ALLOWED_MIME = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

const phone = text(24).refine((v) => normalisePhone(v) !== null, "Enter a valid phone number");

export const partnerProfileSchema = z.object({
  companyName: text(140).min(2, "Enter your company or trading name"),
  contactName: text(120).min(2, "Enter the contact person's name"),
  phone,
  city: text(80).min(2, "Enter your city"),
  serviceRegions: z.array(text(80).min(2)).min(1, "Add at least one service region").max(15),
  reraNumber: text(60).default(""),
});

export const registerPartnerSchema = partnerProfileSchema.extend({
  consent: z.literal(true, { error: "You must accept the partner terms of use and privacy notice to register" }),
});

export const partnerProfileUpdateSchema = partnerProfileSchema.partial();

export const acceptAgreementSchema = z.object({ version: z.literal(CURRENT_AGREEMENT_VERSION, { error: "Agreement version is out of date. Reload the page." }), accept: z.literal(true, { error: "You must accept the agreement" }) });

export const reviewNoteSchema = z.object({ note: text(1000).min(5, "Add a note of at least 5 characters") });

export const taskCreateSchema = z.object({
  title: text(160).min(2, "Enter a task title"),
  dueAt: z.string().datetime({ offset: true }).nullable().default(null),
  leadId: z.string().min(1).nullable().default(null),
});

export const referralLinkCreateSchema = z.object({ projectId: z.string().min(1).nullable().default(null), campaign: text(60).default("") });

export const supportTicketSchema = z.object({ subject: text(140).min(3, "Enter a subject"), body: text(4000).min(10, "Describe the issue in at least 10 characters") });
export const supportReplySchema = z.object({ body: text(4000).min(1, "Write a reply") });

export const PARTNER_STATUS_LABEL = {
  DRAFT: "Draft",
  PENDING_REVIEW: "Under review",
  CHANGES_REQUESTED: "Changes requested",
  APPROVED: "Approved",
  REJECTED: "Not approved",
  SUSPENDED: "Suspended",
} as const;
