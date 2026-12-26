import { SEO_DESCRIPTION_RANGE, SEO_TITLE_RANGE, type SeoFields } from "./schema";

export type CheckItem = { id: string; label: string; status: "pass" | "warn" | "fail"; detail: string };

export function lengthStatus(len: number, range: { min: number; max: number }): "pass" | "warn" | "fail" {
  if (len === 0) return "fail";
  return len >= range.min && len <= range.max ? "pass" : "warn";
}

export function isSafeUrlOrPath(value: string): boolean {
  if (value.startsWith("/")) return !value.startsWith("//") && !value.includes("\\");
  try {
    const u = new URL(value);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password;
  } catch {
    return false;
  }
}

export function isSameSite(value: string, appUrl: string): boolean {
  if (value.startsWith("/")) return !value.startsWith("//") && !value.includes("\\");
  try {
    return new URL(value).origin === new URL(appUrl).origin;
  } catch {
    return false;
  }
}

/** Content checklist for one entity's SEO fields. `fallbackTitle` is the entity's own title used when no SEO title is set. */
export function seoChecklist(seo: SeoFields, fallbackTitle: string, appUrl: string): CheckItem[] {
  const title = seo.title ?? fallbackTitle;
  const desc = seo.description ?? "";
  const items: CheckItem[] = [];
  items.push({
    id: "title",
    label: "Title length",
    status: lengthStatus(title.length, SEO_TITLE_RANGE),
    detail: `${title.length} characters; aim for ${SEO_TITLE_RANGE.min}-${SEO_TITLE_RANGE.max}.`,
  });
  items.push({
    id: "description",
    label: "Meta description",
    status: lengthStatus(desc.length, SEO_DESCRIPTION_RANGE),
    detail: desc.length === 0 ? "No description set." : `${desc.length} characters; aim for ${SEO_DESCRIPTION_RANGE.min}-${SEO_DESCRIPTION_RANGE.max}.`,
  });
  if (seo.canonical) {
    const ok = isSameSite(seo.canonical, appUrl);
    items.push({ id: "canonical", label: "Canonical URL", status: ok ? "pass" : "fail", detail: ok ? "Points at this site." : "Canonical must be a path or a URL on this site." });
  } else {
    items.push({ id: "canonical", label: "Canonical URL", status: "pass", detail: "Not set; the page's own URL is used." });
  }
  if (seo.ogImage) {
    const ok = isSafeUrlOrPath(seo.ogImage);
    items.push({ id: "og-image", label: "Social image", status: ok ? "pass" : "fail", detail: ok ? "Valid image reference." : "Image must be a path or http(s) URL." });
  } else {
    items.push({ id: "og-image", label: "Social image", status: "warn", detail: "No social image; shares will show no preview picture." });
  }
  items.push({
    id: "robots",
    label: "Indexing",
    status: seo.noindex ? "warn" : "pass",
    detail: seo.noindex ? "Marked noindex: search engines are asked not to list this page." : "Indexable.",
  });
  return items;
}

/** Approval needs no failing check; warnings are allowed. */
export const canApprove = (items: CheckItem[]) => items.every((i) => i.status !== "fail");
