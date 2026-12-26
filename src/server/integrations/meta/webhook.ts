import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const WEBHOOK_MAX_AGE_SEC = 72 * 3600;
export const WEBHOOK_MAX_FUTURE_SKEW_SEC = 300;

const safeEqual = (a: string, b: string) => {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
};

/** Verifies Meta's `X-Hub-Signature-256: sha256=<hex>` over the raw request body in constant time. */
export function verifyHubSignature(rawBody: string | Buffer, header: string | null, appSecret: string): boolean {
  if (!header || !appSecret) return false;
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!m) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody).digest("hex");
  return safeEqual(expected, m[1]!.toLowerCase());
}

export const signHubBody = (rawBody: string | Buffer, appSecret: string) => `sha256=${createHmac("sha256", appSecret).update(rawBody).digest("hex")}`;

/** Subscription handshake: returns the challenge to echo, or null when the request must be refused. */
export function answerChallenge(params: URLSearchParams, expectedToken: string | undefined): string | null {
  if (!expectedToken) return null;
  if (params.get("hub.mode") !== "subscribe") return null;
  const token = params.get("hub.verify_token") ?? "";
  const challenge = params.get("hub.challenge");
  if (!challenge || !safeEqual(token, expectedToken)) return null;
  return challenge;
}

/** Replay window for events that carry a timestamp. Uniqueness of the event id covers exact replays beyond the window. */
export function isFreshEvent(timeSec: number | null, now: Date = new Date()): boolean {
  if (timeSec === null) return true;
  const delta = now.getTime() / 1000 - timeSec;
  return delta <= WEBHOOK_MAX_AGE_SEC && delta >= -WEBHOOK_MAX_FUTURE_SKEW_SEC;
}

const entrySchema = z.object({
  id: z.string().min(1).max(64),
  time: z.number().int().positive().optional(),
  changes: z.array(z.object({ field: z.string().min(1).max(64), value: z.unknown() })).max(100).optional(),
  messaging: z.array(z.unknown()).max(100).optional(),
});

export const metaEnvelopeSchema = z.object({
  object: z.enum(["page", "instagram", "whatsapp_business_account"]),
  entry: z.array(entrySchema).min(1).max(100),
});

const leadgenValueSchema = z.object({
  leadgen_id: z.union([z.string(), z.number()]).transform(String),
  page_id: z.union([z.string(), z.number()]).transform(String).optional(),
  form_id: z.union([z.string(), z.number()]).transform(String).optional(),
  ad_id: z.union([z.string(), z.number()]).transform(String).optional(),
  adgroup_id: z.union([z.string(), z.number()]).transform(String).optional(),
  created_time: z.number().int().optional(),
});
export type LeadgenValue = z.infer<typeof leadgenValueSchema>;

export type MetaEvent =
  | { kind: "leadgen"; eventId: string; timeSec: number | null; value: LeadgenValue; raw: unknown }
  | { kind: "other"; eventId: string; timeSec: number | null; field: string; raw: unknown };

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 24);

export function extractMetaEvents(payload: unknown): MetaEvent[] | null {
  const parsed = metaEnvelopeSchema.safeParse(payload);
  if (!parsed.success) return null;
  const out: MetaEvent[] = [];
  for (const entry of parsed.data.entry) {
    for (const ch of entry.changes ?? []) {
      if (parsed.data.object === "page" && ch.field === "leadgen") {
        const v = leadgenValueSchema.safeParse(ch.value);
        if (v.success) {
          out.push({ kind: "leadgen", eventId: `leadgen:${v.data.leadgen_id}`, timeSec: v.data.created_time ?? entry.time ?? null, value: v.data, raw: ch.value });
          continue;
        }
      }
      out.push({ kind: "other", eventId: `${parsed.data.object}:${entry.id}:${ch.field}:${hash(ch.value)}`, timeSec: entry.time ?? null, field: ch.field, raw: ch.value });
    }
  }
  return out;
}
