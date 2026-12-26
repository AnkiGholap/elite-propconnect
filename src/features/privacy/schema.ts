import { z } from "zod";
import { normalizeEmail, normalizePhone } from "@/features/public/contact-key";

export const REQUEST_TYPES = ["access", "deletion", "optout"] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];
export const REQUEST_TYPE_LABEL: Record<RequestType, string> = { access: "Access my data", deletion: "Delete my data", optout: "Stop contacting me" };

/** DeletionRequest.status encodes state and type as "<STATE>:<type>". */
export const REQUEST_STATES = ["OPEN", "DONE", "REJECTED"] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

export const encodeStatus = (state: RequestState, type: RequestType) => `${state}:${type}`;
export function parseStatus(status: string): { state: RequestState; type: RequestType } {
  const [s, t] = status.split(":");
  const state = (REQUEST_STATES as readonly string[]).includes(s ?? "") ? (s as RequestState) : "OPEN";
  const type = (REQUEST_TYPES as readonly string[]).includes(t ?? "") ? (t as RequestType) : "access";
  return { state, type };
}

export const publicRequestSchema = z
  .object({
    type: z.enum(REQUEST_TYPES),
    contact: z.string().trim().min(5, "Enter your phone number or email").max(254),
    website: z.string().max(200).optional(),
  })
  .superRefine((v, ctx) => {
    if (!normalizePhone(v.contact) && !normalizeEmail(v.contact)) ctx.addIssue({ code: "custom", path: ["contact"], message: "Enter a valid phone number or email address" });
  });
export type PublicRequestInput = z.infer<typeof publicRequestSchema>;

export const handleActionSchema = z.object({ note: z.string().trim().max(1000).optional() });

export const RETENTION_MIN_DAYS = 30;
export const retentionSchema = z.object({ retentionDays: z.number().int().min(RETENTION_MIN_DAYS).max(3650) });
export const DEFAULT_RETENTION_DAYS = 730;

export const PRIVACY_REQUEST_ACK =
  "If we hold data matching these details, your request will be reviewed and we will contact you using the details you gave. This usually takes a few working days.";
