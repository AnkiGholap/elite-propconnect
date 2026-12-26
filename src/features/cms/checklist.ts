import { markdownWordCount, wordCount } from "./markdown";
import type { CmsContent, CmsKind, LocalityContent, PageContent, PostContent } from "./schema";
import { LOCALITY_GUIDE_FIELDS } from "./schema";

export type CheckStatus = "pass" | "warn" | "fail";
export type ChecklistItem = { id: string; label: string; status: CheckStatus; detail: string };

export const THRESHOLDS = {
  postWords: 150,
  pageWords: 60,
  localityTotalWords: 300,
  localitySectionWords: 40,
  localitySections: 3,
  nearDuplicate: 0.6,
} as const;

export type Peer = { id: string; title: string; summary: string; seoTitle?: string; seoDescription?: string };
export type SeoHints = { title?: string; description?: string };

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

const item = (id: string, label: string, ok: boolean, detail: string, soft = false): ChecklistItem => ({
  id,
  label,
  status: ok ? "pass" : soft ? "warn" : "fail",
  detail,
});

/** Word-shingle Jaccard similarity; catches copy-pasted templates across guides. */
export function similarity(a: string, b: string, size = 3): number {
  const grams = (t: string) => {
    const w = norm(t).split(" ").filter(Boolean);
    const set = new Set<string>();
    for (let i = 0; i + size <= w.length; i++) set.add(w.slice(i, i + size).join(" "));
    return set;
  };
  const A = grams(a);
  const B = grams(b);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const g of A) if (B.has(g)) shared++;
  return shared / (A.size + B.size - shared);
}

function uniqueness(title: string, copy: string, seo: SeoHints, peers: Peer[]): ChecklistItem[] {
  const dupTitle = peers.find((p) => norm(p.title) === norm(title));
  const items = [item("unique-title", "Title is unique", !dupTitle, dupTitle ? `Same title as "${dupTitle.title}"` : "No other item uses this title")];
  if (seo.title) {
    const d = peers.find((p) => p.seoTitle && norm(p.seoTitle) === norm(seo.title!));
    items.push(item("unique-seo-title", "SEO title is unique", !d, d ? `Same SEO title as "${d.title}"` : "Distinct from other items"));
  }
  if (seo.description) {
    const d = peers.find((p) => p.seoDescription && norm(p.seoDescription) === norm(seo.description!));
    items.push(item("unique-seo-description", "Meta description is unique", !d, d ? `Same description as "${d.title}"` : "Distinct from other items"));
  }
  if (copy.trim()) {
    const near = peers.find((p) => p.summary.trim() && similarity(copy, p.summary) >= THRESHOLDS.nearDuplicate);
    items.push(item("not-duplicate", "Copy is not a near-duplicate", !near, near ? `Reads like "${near.title}"; rewrite with facts specific to this item` : "Distinct from other items"));
  }
  return items;
}

export function postChecklist(c: PostContent, peers: Peer[], seo: SeoHints = {}): ChecklistItem[] {
  const words = markdownWordCount(c.body);
  return [
    item("excerpt", "Excerpt written", c.excerpt.trim().length >= 40, `${c.excerpt.trim().length} characters (40+ needed)`),
    item("length", `At least ${THRESHOLDS.postWords} words`, words >= THRESHOLDS.postWords, `${words} words`),
    item("title-length", "Title is 10-70 characters", c.title.length >= 10 && c.title.length <= 70, `${c.title.length} characters`, true),
    ...uniqueness(c.title, c.body, seo, peers),
  ];
}

export function pageChecklist(c: PageContent, peers: Peer[], seo: SeoHints = {}): ChecklistItem[] {
  let words = 0;
  for (const s of c.sections) {
    if (s.type === "text") words += markdownWordCount(s.body) + wordCount(s.heading);
    else if (s.type === "hero") words += wordCount(`${s.heading} ${s.subheading}`);
    else if (s.type === "list") words += s.items.reduce((n, i) => n + wordCount(i), 0) + wordCount(s.heading);
    else if (s.type === "faq") words += s.items.reduce((n, i) => n + wordCount(`${i.question} ${i.answer}`), 0) + wordCount(s.heading);
    else words += wordCount(`${s.heading} ${s.body}`);
  }
  return [
    item("sections", "Has at least one section", c.sections.length > 0, `${c.sections.length} sections`),
    item("length", `At least ${THRESHOLDS.pageWords} words`, words >= THRESHOLDS.pageWords, `${words} words`),
    ...uniqueness(c.title, "", seo, peers),
  ];
}

export function localityChecklist(c: LocalityContent, peers: Peer[], seo: SeoHints = {}): ChecklistItem[] {
  const parts = [c.summary, ...LOCALITY_GUIDE_FIELDS.map((f) => c[f])];
  const counts = parts.map(markdownWordCount);
  const total = counts.reduce((a, b) => a + b, 0);
  const filled = counts.slice(1).filter((n) => n >= THRESHOLDS.localitySectionWords).length;
  return [
    item("length", `At least ${THRESHOLDS.localityTotalWords} words of original guidance`, total >= THRESHOLDS.localityTotalWords, `${total} words`),
    item("sections", `At least ${THRESHOLDS.localitySections} guide sections of ${THRESHOLDS.localitySectionWords}+ words`, filled >= THRESHOLDS.localitySections, `${filled} of ${LOCALITY_GUIDE_FIELDS.length} sections are substantial`),
    item("summary", "Overview written", counts[0]! >= 30, `${counts[0]} words (30+ needed)`),
    item("hero", "Hero image selected", !!c.heroImageKey, c.heroImageKey ? "Image set" : "Upload or choose a hero image"),
    item("hero-alt", "Hero image has alt text", !c.heroImageKey || c.heroAlt.trim().length >= 8, c.heroAlt.trim() ? `${c.heroAlt.trim().length} characters` : "Describe the image for screen readers"),
    item("sources", "Sources / verification note recorded", c.sourcesNote.trim().length >= 10, "Say where facts came from and when they were checked"),
    item("best-for", "Audience (best for) listed", c.bestFor.length > 0, `${c.bestFor.length} entries`, true),
    ...uniqueness(`${c.name}, ${c.city}`, parts.join(" "), seo, peers),
  ];
}

export function runChecklist(kind: CmsKind, content: CmsContent, peers: Peer[], seo: SeoHints = {}): ChecklistItem[] {
  if (kind === "post") return postChecklist(content as PostContent, peers, seo);
  if (kind === "page") return pageChecklist(content as PageContent, peers, seo);
  return localityChecklist(content as LocalityContent, peers, seo);
}

export const checklistBlocks = (items: ChecklistItem[]) => items.some((i) => i.status === "fail");
