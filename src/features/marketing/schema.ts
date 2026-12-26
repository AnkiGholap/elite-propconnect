import { z } from "zod";
import { FORMAT_KEYS, POST_CHANNELS } from "./constants";

const format = z.enum(FORMAT_KEYS as [string, ...string[]]);

export const generateContentSchema = z.object({
  projectId: z.string().min(1),
  objective: z.enum(["AWARENESS", "LAUNCH", "SITE_VISIT", "LEAD_GEN"]),
  format,
  locale: z.enum(["en-IN", "hi-IN"]),
  channel: z.enum(["INSTAGRAM", "FACEBOOK", "WHATSAPP"]).default("INSTAGRAM"),
});

export const createCreativeSchema = z.object({
  projectId: z.string().min(1),
  /** Version the content was generated from; must still be the published version when saved. */
  projectVersionId: z.string().min(1),
  objective: z.enum(["AWARENESS", "LAUNCH", "SITE_VISIT", "LEAD_GEN"]),
  locale: z.enum(["en-IN", "hi-IN"]),
  format,
  caption: z.string().trim().min(1).max(5000),
  hashtags: z.array(z.string().regex(/^#[\p{L}\p{N}_]{1,60}$/u)).max(30).default([]),
  landingUrl: z.string().trim().url().max(500),
  altText: z.string().trim().min(5, "Alt text is required").max(300),
  storageKey: z.string().regex(/^public\/marketing-creatives\/[0-9a-f-]{36}\.(png|jpg)$/).nullable().default(null),
});

export const createPostSchema = z.object({
  creativeId: z.string().min(1),
  channels: z.array(z.enum(POST_CHANNELS)).min(1).max(4),
});

export const updatePostSchema = z.object({
  caption: z.string().trim().min(1).max(5000).optional(),
  hashtags: z.array(z.string().regex(/^#[\p{L}\p{N}_]{1,60}$/u)).max(30).optional(),
  altText: z.string().trim().min(5).max(300).optional(),
});

export const scheduleSchema = z.object({ scheduledAt: z.string().datetime() });
export const rejectSchema = z.object({ reason: z.string().trim().min(3).max(500) });
export const manualConfirmSchema = z.object({ channel: z.enum(["WHATSAPP_CHANNEL", "WHATSAPP_STATUS"]) });
export const cancelSchema = z.object({ reason: z.string().trim().max(500).optional() });

export const whatsappSendSchema = z.object({
  leadId: z.string().min(1),
  templateName: z.string().regex(/^[a-z0-9_]{1,512}$/),
  language: z.string().regex(/^[a-z]{2}(_[A-Z]{2})?$/).default("en"),
  bodyParams: z.array(z.string().trim().min(1).max(200)).max(10).default([]),
  requestKey: z.string().min(8).max(80),
});

export const confirmActionSchema = z.object({ confirm: z.literal(true) });
