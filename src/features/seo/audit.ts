const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

const stripTags = (s: string) => decode(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? decode(m[1] ?? m[2] ?? m[3] ?? "") : null;
};

export type PageFacts = {
  title: string | null;
  description: string | null;
  h1Count: number;
  h1Text: string | null;
  canonical: string | null;
  noindex: boolean;
  imagesMissingAlt: number;
  imageCount: number;
  links: string[];
  textLength: number;
};

/** Lightweight, dependency-free extraction from server-rendered HTML. */
export function extractFacts(html: string): PageFacts {
  const body = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ");
  const head = /<head[\s\S]*?<\/head>/i.exec(html)?.[0] ?? html;
  const titleM = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head);
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const meta = (name: string) => metas.find((t) => attr(t, "name")?.toLowerCase() === name);
  const description = meta("description");
  const robots = meta("robots");
  const canonicalTag = [...head.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).find((t) => attr(t, "rel")?.toLowerCase() === "canonical");
  const h1s = [...body.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => stripTags(m[1]!));
  const imgs = [...body.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const decorative = (t: string) => attr(t, "role") === "presentation" || attr(t, "aria-hidden") === "true";
  const missing = imgs.filter((t) => !decorative(t) && attr(t, "alt") === null).length;
  const links = [...body.matchAll(/<a\b[^>]*>/gi)].map((m) => attr(m[0], "href")).filter((h): h is string => !!h);
  return {
    title: titleM ? stripTags(titleM[1]!) || null : null,
    description: description ? (attr(description, "content") ?? "").trim() || null : null,
    h1Count: h1s.length,
    h1Text: h1s[0] ?? null,
    canonical: canonicalTag ? attr(canonicalTag, "href") : null,
    noindex: /noindex/i.test(robots ? (attr(robots, "content") ?? "") : ""),
    imagesMissingAlt: missing,
    imageCount: imgs.length,
    links,
    textLength: stripTags(body).length,
  };
}

/** Reduces hrefs to unique same-site paths; skips mailto/tel/anchors/other origins. */
export function internalLinks(hrefs: string[], origin: string, pageUrl: string): string[] {
  const out = new Set<string>();
  for (const h of hrefs) {
    if (/^(mailto:|tel:|sms:|javascript:|data:|#)/i.test(h.trim())) continue;
    try {
      const u = new URL(h, pageUrl);
      if (u.origin !== origin) continue;
      out.add(u.pathname + u.search);
    } catch {
      continue;
    }
  }
  return [...out];
}

const SOFT_404 = /\b(page not found|not available|404|no longer available|nothing here)\b/i;
export const THIN_TEXT = 250;

export type AuditPage = {
  path: string;
  status: number;
  redirectTo?: string | null;
  title: string | null;
  description: string | null;
  h1Count: number;
  canonical: string | null;
  noindex: boolean;
  imagesMissingAlt: number;
  textLength: number;
  error?: string;
};

export type AuditIssue = { type: string; severity: "error" | "warning"; path: string; detail: string };

export function soft404Signal(status: number, facts: { title: string | null; h1Text: string | null; textLength: number }): string | null {
  if (status !== 200) return null;
  if (SOFT_404.test(facts.title ?? "") || SOFT_404.test(facts.h1Text ?? "")) return "Returns 200 but the title or heading reads like an error page";
  if (facts.textLength < THIN_TEXT) return `Returns 200 with very little text (${facts.textLength} characters)`;
  return null;
}

/** Per-page issues plus cross-page duplicate detection. */
export function evaluatePages(pages: AuditPage[], siteOrigin: string): AuditIssue[] {
  const issues: AuditIssue[] = [];
  const push = (type: string, severity: AuditIssue["severity"], path: string, detail: string) => issues.push({ type, severity, path, detail });
  const titles = new Map<string, string[]>();
  const descriptions = new Map<string, string[]>();

  for (const p of pages) {
    if (p.error) {
      push("fetch_error", "error", p.path, p.error);
      continue;
    }
    if (p.status >= 400) {
      push("http_error", "error", p.path, `Responded with HTTP ${p.status}`);
      continue;
    }
    if (p.status >= 300) {
      push("redirect", "warning", p.path, `Redirects (HTTP ${p.status}) to ${p.redirectTo ?? "unknown"}; list the final URL instead`);
      continue;
    }
    if (!p.title) push("missing_title", "error", p.path, "No <title>");
    else titles.set(p.title.trim().toLowerCase(), [...(titles.get(p.title.trim().toLowerCase()) ?? []), p.path]);
    if (!p.description) push("missing_description", "warning", p.path, "No meta description");
    else descriptions.set(p.description.trim().toLowerCase(), [...(descriptions.get(p.description.trim().toLowerCase()) ?? []), p.path]);
    if (p.h1Count === 0) push("missing_h1", "error", p.path, "No <h1>");
    else if (p.h1Count > 1) push("multiple_h1", "warning", p.path, `${p.h1Count} <h1> elements`);
    if (p.imagesMissingAlt > 0) push("missing_alt", "warning", p.path, `${p.imagesMissingAlt} image(s) without an alt attribute`);
    if (p.canonical) {
      try {
        const c = new URL(p.canonical, siteOrigin);
        if (c.origin !== siteOrigin) push("canonical_offsite", "error", p.path, `Canonical points to another origin (${c.origin})`);
        else if (c.pathname.replace(/\/$/, "") !== p.path.split("?")[0]!.replace(/\/$/, "")) push("non_canonical", "warning", p.path, `Canonical points to ${c.pathname}`);
      } catch {
        push("canonical_invalid", "error", p.path, "Canonical is not a valid URL");
      }
    } else if (!p.noindex) push("missing_canonical", "warning", p.path, "No canonical link");
    const soft = soft404Signal(p.status, { title: p.title, h1Text: null, textLength: p.textLength });
    if (soft) push("soft_404", "warning", p.path, soft);
  }
  for (const [, paths] of titles) if (paths.length > 1) for (const path of paths) push("duplicate_title", "warning", path, `Title shared with ${paths.length - 1} other page(s)`);
  for (const [, paths] of descriptions) if (paths.length > 1) for (const path of paths) push("duplicate_description", "warning", path, `Description shared with ${paths.length - 1} other page(s)`);
  return issues;
}

export function summarise(issues: AuditIssue[]) {
  const byType: Record<string, number> = {};
  for (const i of issues) byType[i.type] = (byType[i.type] ?? 0) + 1;
  return { errors: issues.filter((i) => i.severity === "error").length, warnings: issues.filter((i) => i.severity === "warning").length, byType };
}

export const ISSUE_LABEL: Record<string, string> = {
  fetch_error: "Page could not be fetched",
  http_error: "HTTP error",
  redirect: "Listed URL redirects",
  missing_title: "Missing title",
  duplicate_title: "Duplicate title",
  missing_description: "Missing meta description",
  duplicate_description: "Duplicate meta description",
  missing_h1: "Missing H1",
  multiple_h1: "More than one H1",
  missing_alt: "Images without alt text",
  non_canonical: "Canonical points elsewhere",
  canonical_offsite: "Canonical on another origin",
  canonical_invalid: "Invalid canonical",
  missing_canonical: "No canonical link",
  soft_404: "Possible soft 404",
  broken_link: "Broken internal link",
};
