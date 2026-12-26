import { z } from "zod";
import { CONSTRUCTION_STATUSES } from "@/features/projects/schema";

export const REQUEST_KINDS = ["PROJECT_UPDATE", "INVENTORY_STATUS", "UNIT_PRICE", "COMMISSION_MILESTONE"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];
export const REQUEST_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const KIND_LABEL: Record<RequestKind, string> = {
  PROJECT_UPDATE: "Project update",
  INVENTORY_STATUS: "Unit status change",
  UNIT_PRICE: "Unit price change",
  COMMISSION_MILESTONE: "Commission milestone",
};
export const STATUS_LABEL: Record<RequestStatus, string> = { PENDING: "Pending review", APPROVED: "Approved", REJECTED: "Rejected" };

const UNIT_STATUSES = ["AVAILABLE", "HOLD", "BOOKED", "UNAVAILABLE"] as const;
const text = (max: number) => z.string().trim().max(max);
const paise = z.number().int().nonnegative().max(10_000_000_000_000);

export const projectUpdateSchema = z
  .object({
    description: text(8000).optional(),
    tagline: text(200).optional(),
    possessionDate: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM").nullable().optional(),
    constructionStatus: z.enum(CONSTRUCTION_STATUSES).optional(),
    amenities: z.array(text(80).min(1)).max(80).optional(),
    configurations: z
      .array(
        z
          .object({ label: text(80).min(1), priceMinPaise: paise.nullable(), priceMaxPaise: paise.nullable() })
          .refine((c) => c.priceMinPaise === null || c.priceMaxPaise === null || c.priceMinPaise <= c.priceMaxPaise, {
            message: "Minimum price must not exceed maximum price",
            path: ["priceMaxPaise"],
          }),
      )
      .max(40)
      .optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Change at least one field" });
export type ProjectUpdatePayload = z.infer<typeof projectUpdateSchema>;

export const projectUpdateRequestSchema = z.object({ changes: projectUpdateSchema, reason: text(500).optional() });

const reason = text(500).min(3, "Give a short reason");
export const inventoryRequestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("INVENTORY_STATUS"), unitId: z.string().min(1).max(40), status: z.enum(UNIT_STATUSES), reason }),
  z.object({ kind: z.literal("UNIT_PRICE"), unitId: z.string().min(1).max(40), pricePaise: paise, reason }),
]);

export const MILESTONES = ["AGREEMENT_SIGNED", "REGISTRATION_DONE", "FIRST_PAYMENT_RECEIVED", "POSSESSION_HANDED_OVER"] as const;
export const MILESTONE_LABEL: Record<(typeof MILESTONES)[number], string> = {
  AGREEMENT_SIGNED: "Agreement signed",
  REGISTRATION_DONE: "Registration done",
  FIRST_PAYMENT_RECEIVED: "First payment received",
  POSSESSION_HANDED_OVER: "Possession handed over",
};
export const milestoneRequestSchema = z.object({
  milestone: z.enum(MILESTONES),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date"),
  note: text(500).optional(),
});

export const builderBookingActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm"), confirmationReference: z.string().trim().min(3, "Enter your confirmation reference").max(80), note: text(500).optional() }),
  z.object({ action: z.literal("reject"), reason: z.string().trim().min(3, "Give a reason").max(500) }),
]);

export const builderVisitOutcomeSchema = z.object({ outcome: z.enum(["COMPLETED", "NO_SHOW"]), note: text(500).optional() });

export const reviewDecisionSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("APPROVE"), note: text(500).optional() }),
  z.object({ decision: z.literal("REJECT"), note: z.string().trim().min(3, "A reason is required").max(500) }),
]);

/** Stored payloads (what is persisted on the request row). */
export const storedPayloadSchemas = {
  PROJECT_UPDATE: z.object({ changes: projectUpdateSchema, reason: text(500).optional() }),
  INVENTORY_STATUS: z.object({ unitId: z.string(), unitCode: z.string(), status: z.enum(UNIT_STATUSES), fromStatus: z.enum(UNIT_STATUSES), expectedVersion: z.number().int().nonnegative(), reason: z.string() }),
  UNIT_PRICE: z.object({ unitId: z.string(), unitCode: z.string(), pricePaise: paise, fromPricePaise: paise.nullable(), expectedVersion: z.number().int().nonnegative(), reason: z.string() }),
  COMMISSION_MILESTONE: z.object({ bookingId: z.string(), bookingReference: z.string(), milestone: z.enum(MILESTONES), occurredOn: z.string(), note: z.string().optional() }),
} as const;
