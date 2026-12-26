import { z } from "zod";

export const DEFAULT_HOLD_HOURS = 48;
export const DEFAULT_STALE_HOURS = 72;

const text = (max: number) => z.string().trim().max(max);
const paise = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);

export const bookingRequestSchema = z.object({
  leadId: z.string().min(1).max(40),
  unitId: z.string().min(1).max(40),
  agreedPricePaise: paise.optional(),
  note: text(500).optional(),
});

export const bookingActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm"), confirmationReference: z.string().trim().min(3).max(80), agreedPricePaise: paise.optional(), note: text(500).optional() }),
  z.object({ action: z.literal("reject"), reason: z.string().trim().min(3).max(500) }),
  z.object({ action: z.literal("cancel"), reason: z.string().trim().min(3).max(500) }),
  z.object({ action: z.literal("note"), note: z.string().trim().min(1).max(1000) }),
]);
export type BookingAction = z.output<typeof bookingActionSchema>;

export const partnerBookingActionSchema = z.object({ action: z.literal("cancel"), reason: z.string().trim().min(3).max(500) });

export const BOOKING_DOC_MAX_BYTES = 10 * 1024 * 1024;
export const BOOKING_DOC_MIME = ["application/pdf", "image/jpeg", "image/png"];
