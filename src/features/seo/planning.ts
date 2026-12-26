import { z } from "zod";

export const KEYWORD_INTENTS = ["informational", "commercial", "transactional", "navigational"] as const;
export const KEYWORD_STATUSES = ["planned", "targeting", "published", "dropped"] as const;
export const CALENDAR_KINDS = ["post", "page", "guide", "update"] as const;
export const CALENDAR_STATUSES = ["idea", "drafting", "review", "scheduled", "done"] as const;
export const MAX_PLAN_ITEMS = 500;

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), text(max).optional());

export const keywordInputSchema = z.object({
  keyword: text(120).min(2, "Keyword is required"),
  intent: z.enum(KEYWORD_INTENTS).default("informational"),
  city: optionalText(80),
  targetPath: optionalText(300),
  status: z.enum(KEYWORD_STATUSES).default("planned"),
  notes: optionalText(500),
});
export type KeywordInput = z.infer<typeof keywordInputSchema>;
export type KeywordItem = KeywordInput & { id: string; createdAt: string };

export const calendarInputSchema = z.object({
  title: text(160).min(2, "Title is required"),
  kind: z.enum(CALENDAR_KINDS).default("post"),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-03-31"),
  status: z.enum(CALENDAR_STATUSES).default("idea"),
  keyword: optionalText(120),
  notes: optionalText(500),
});
export type CalendarInput = z.infer<typeof calendarInputSchema>;
export type CalendarItem = CalendarInput & { id: string; createdAt: string };

export const PLAN_KINDS = {
  keywords: { key: "seo.keywords", schema: keywordInputSchema },
  calendar: { key: "seo.calendar", schema: calendarInputSchema },
} as const;
export type PlanKind = keyof typeof PLAN_KINDS;
export const isPlanKind = (v: string): v is PlanKind => v === "keywords" || v === "calendar";
