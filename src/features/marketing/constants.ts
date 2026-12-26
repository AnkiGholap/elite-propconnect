export const CREATIVE_FORMATS = {
  "1080x1080": { width: 1080, height: 1080, label: "Square 1:1", ratio: "1:1" },
  "1080x1350": { width: 1080, height: 1350, label: "Portrait 4:5", ratio: "4:5" },
  "1080x1920": { width: 1080, height: 1920, label: "Story 9:16", ratio: "9:16" },
} as const;
export type CreativeFormat = keyof typeof CREATIVE_FORMATS;
export const FORMAT_KEYS = Object.keys(CREATIVE_FORMATS) as CreativeFormat[];

export const OBJECTIVES = {
  AWARENESS: "Awareness",
  LAUNCH: "Launch announcement",
  SITE_VISIT: "Site visits",
  LEAD_GEN: "Lead generation",
} as const;
export type ContentObjective = keyof typeof OBJECTIVES;

export const LOCALES = { "en-IN": "English (India)", "hi-IN": "Hindi" } as const;
export type ContentLocale = keyof typeof LOCALES;

export const POST_CHANNELS = ["INSTAGRAM", "FACEBOOK", "WHATSAPP_CHANNEL", "WHATSAPP_STATUS"] as const;
export type PostChannel = (typeof POST_CHANNELS)[number];
export const API_CHANNELS: readonly PostChannel[] = ["INSTAGRAM", "FACEBOOK"];
export const MANUAL_CHANNELS: readonly PostChannel[] = ["WHATSAPP_CHANNEL", "WHATSAPP_STATUS"];
export const CHANNEL_LABEL: Record<string, string> = {
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook Page",
  WHATSAPP_CHANNEL: "WhatsApp Channel",
  WHATSAPP_STATUS: "WhatsApp Status",
  WHATSAPP_API: "WhatsApp Business API",
};

export const INSTAGRAM_CAPTION_MAX = 2200;
export const INSTAGRAM_HASHTAG_MAX = 30;
export const FACEBOOK_CAPTION_MAX = 5000;
export const MIN_SCHEDULE_LEAD_MS = 60_000;

export const PROVIDER_KEYS = ["meta", "whatsapp", "google_ads"] as const;
export type ProviderKey = (typeof PROVIDER_KEYS)[number];
export const PROVIDER_LABEL: Record<ProviderKey, string> = { meta: "Meta (Instagram, Facebook, Ads)", whatsapp: "WhatsApp Business Platform", google_ads: "Google Ads" };

export type IntegrationStatusValue = "NOT_CONFIGURED" | "CONFIGURED" | "CONNECTED" | "PERMISSION_LIMITED" | "ACTION_REQUIRED" | "FAILED";
