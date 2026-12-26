import { formatPaise } from "@/lib/format";
import { INSTAGRAM_CAPTION_MAX, INSTAGRAM_HASHTAG_MAX, type ContentLocale, type ContentObjective, type CreativeFormat } from "./constants";
import type { ProjectFacts } from "./facts";
import { postUtmKey, withUtm } from "./utm";

export type GeneratedContent = {
  headline: string;
  body: string;
  cta: string;
  hashtags: string[];
  disclaimer: string;
  landingUrl: string;
  caption: string;
  altText: string;
  warnings: string[];
  generator: "template";
};

type Copy = {
  cta: Record<ContentObjective, string>;
  hook: Record<ContentObjective, (f: ProjectFacts) => string>;
  by: string;
  possession: string;
  rera: string;
  from: string;
  illustrative: string;
  link: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function formatPossession(ym: string | null): string | null {
  const m = ym ? /^(\d{4})-(\d{2})$/.exec(ym) : null;
  if (!m) return null;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${month} ${m[1]}` : null;
}

const COPY: Record<ContentLocale, Copy> = {
  "en-IN": {
    cta: { AWARENESS: "Explore the project", LAUNCH: "Register your interest", SITE_VISIT: "Book a site visit", LEAD_GEN: "Talk to our advisor" },
    hook: {
      AWARENESS: (f) => `${f.name}, ${f.locality}, ${f.city}.`,
      LAUNCH: (f) => `Now open for registration: ${f.name} in ${f.locality}, ${f.city}.`,
      SITE_VISIT: (f) => `Visit ${f.name} in ${f.locality}, ${f.city}.`,
      LEAD_GEN: (f) => `Looking at ${f.locality}, ${f.city}? See ${f.name}.`,
    },
    by: "by",
    possession: "Possession",
    rera: "RERA",
    from: "Starting",
    illustrative: "Images are illustrative.",
    link: "Details",
  },
  "hi-IN": {
    cta: { AWARENESS: "प्रोजेक्ट देखें", LAUNCH: "अपनी रुचि दर्ज करें", SITE_VISIT: "साइट विज़िट बुक करें", LEAD_GEN: "हमारे सलाहकार से बात करें" },
    hook: {
      AWARENESS: (f) => `${f.name}, ${f.locality}, ${f.city}।`,
      LAUNCH: (f) => `${f.locality}, ${f.city} में ${f.name}: पंजीकरण खुले हैं।`,
      SITE_VISIT: (f) => `${f.locality}, ${f.city} में ${f.name} देखने आएँ।`,
      LEAD_GEN: (f) => `${f.locality}, ${f.city} में घर खोज रहे हैं? ${f.name} देखें।`,
    },
    by: "द्वारा",
    possession: "पज़ेशन",
    rera: "RERA",
    from: "शुरुआती",
    illustrative: "चित्र केवल उदाहरण हैं।",
    link: "विवरण",
  },
};

const pascal = (s: string) =>
  s
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase())
    .join("");

export function deriveHashtags(f: ProjectFacts): string[] {
  const tags = [`#${pascal(f.name)}`, `#${pascal(f.locality)}`, `#${pascal(f.city)}RealEstate`, `#${pascal(f.city)}Homes`];
  if (f.constructionStatus === "NEW_LAUNCH") tags.push("#NewLaunch");
  if (f.constructionStatus === "READY_TO_MOVE") tags.push("#ReadyToMove");
  return [...new Set(tags.filter((t) => t.length > 3 && t.length <= 60))].slice(0, INSTAGRAM_HASHTAG_MAX);
}

export type GenerateInput = {
  facts: ProjectFacts;
  objective: ContentObjective;
  locale: ContentLocale;
  format: CreativeFormat;
  siteOrigin: string;
  utmSource: string;
  utmMedium: string;
  creativeKey: string;
};

export function composeCaption(p: { body: string; cta: string; landingUrl: string; disclaimer: string; linkLabel?: string }): string {
  return [p.body, `${p.cta}\n${p.linkLabel ?? "Details"}: ${p.landingUrl}`, p.disclaimer].filter(Boolean).join("\n\n");
}

/** Exact text sent to a channel: caption followed by hashtags. */
export const publishText = (caption: string, hashtags: string[]) => [caption, hashtags.join(" ")].filter(Boolean).join("\n\n");

/** Deterministic: the same facts and options always produce the same copy. Every figure comes from the published facts. */
export function generateContent(i: GenerateInput): GeneratedContent {
  const c = COPY[i.locale];
  const f = i.facts;
  const warnings: string[] = [];
  const lines: string[] = [c.hook[i.objective](f)];
  if (f.tagline) lines.push(f.tagline);
  const spec: string[] = [];
  if (f.configurations.length) spec.push(f.configurations.slice(0, 4).join(", "));
  if (f.priceMinPaise !== null) spec.push(`${c.from} ${formatPaise(f.priceMinPaise)}`);
  else warnings.push("No price on the published project; the caption omits pricing.");
  const poss = formatPossession(f.possessionDate);
  if (poss) spec.push(`${c.possession}: ${poss}`);
  if (spec.length) lines.push(spec.join(" | "));
  if (f.amenities.length) lines.push(f.amenities.slice(0, 4).join(" · "));
  if (f.reraNumber) lines.push(`${c.rera}: ${f.reraNumber}${f.reraAuthority ? ` (${f.reraAuthority})` : ""}`);
  else warnings.push("The published project has no RERA number. Do not publish until it is recorded.");

  const landingUrl = withUtm(`${i.siteOrigin.replace(/\/$/, "")}/projects/${f.slug}`, {
    source: i.utmSource,
    medium: i.utmMedium,
    campaign: postUtmKey(i.creativeKey),
    content: i.format,
  });
  const body = lines.join("\n");
  const cta = c.cta[i.objective];
  const disclaimer = [f.pricingDisclaimer, f.reraDisclaimer, c.illustrative].filter(Boolean).join(" ");
  const hashtags = deriveHashtags(f);
  const caption = composeCaption({ body, cta, landingUrl, disclaimer, linkLabel: c.link });
  const total = publishText(caption, hashtags).length;
  if (total > INSTAGRAM_CAPTION_MAX) warnings.push(`Caption with hashtags is ${total} characters; Instagram allows ${INSTAGRAM_CAPTION_MAX}.`);
  return {
    headline: `${f.name} ${c.by} ${f.builderName}`,
    body,
    cta,
    hashtags,
    disclaimer,
    landingUrl,
    caption,
    altText: `${f.name} in ${f.locality}, ${f.city}`,
    warnings,
    generator: "template",
  };
}
