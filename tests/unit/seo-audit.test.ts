import { describe, expect, it } from "vitest";
import { evaluatePages, extractFacts, internalLinks, soft404Signal, type AuditPage } from "@/features/seo/audit";
import { canApprove, seoChecklist } from "@/features/seo/checks";
import { readSeo } from "@/features/seo/schema";
import { parseConsent, consentCookie } from "@/features/seo/consent";

const HTML = `<!doctype html><html><head><title>Guide &amp; Notes</title>
<meta name="description" content="A short description">
<meta name="robots" content="index,follow"><link rel="canonical" href="https://x.test/guides/a"></head>
<body><h1>One</h1><h1>Two</h1><img src="/a.jpg"><img src="/b.jpg" alt=""><img src="/c.jpg" alt="Tower" >
<a href="/projects/x?y=1">p</a><a href="https://other.test/z">o</a><a href="mailto:a@b.c">m</a><a href="#top">t</a>
<script>var x="<h1>not real</h1>"</script></body></html>`;

describe("audit html extraction", () => {
  const f = extractFacts(HTML);
  it("reads title, description, canonical and headings", () => {
    expect(f.title).toBe("Guide & Notes");
    expect(f.description).toBe("A short description");
    expect(f.canonical).toBe("https://x.test/guides/a");
    expect(f.h1Count).toBe(2);
    expect(f.noindex).toBe(false);
  });
  it("counts only images with no alt attribute (empty alt is decorative)", () => {
    expect(f.imageCount).toBe(3);
    expect(f.imagesMissingAlt).toBe(1);
  });
  it("keeps only same-origin links", () => {
    expect(internalLinks(f.links, "https://x.test", "https://x.test/guides/a")).toEqual(["/projects/x?y=1"]);
  });
});

const page = (over: Partial<AuditPage>): AuditPage => ({ path: "/p", status: 200, title: "T", description: "D", h1Count: 1, canonical: null, noindex: true, imagesMissingAlt: 0, textLength: 2000, ...over });

describe("audit evaluation", () => {
  it("reports missing and duplicate metadata, H1 problems and alt text", () => {
    const issues = evaluatePages(
      [page({ path: "/a", title: null, description: null, h1Count: 0, imagesMissingAlt: 2 }), page({ path: "/b" }), page({ path: "/c" })],
      "https://x.test",
    );
    const types = issues.map((i) => `${i.path}:${i.type}`);
    expect(types).toContain("/a:missing_title");
    expect(types).toContain("/a:missing_description");
    expect(types).toContain("/a:missing_h1");
    expect(types).toContain("/a:missing_alt");
    expect(types).toContain("/b:duplicate_title");
    expect(types).toContain("/c:duplicate_description");
  });

  it("flags non-canonical, off-site canonical, http errors and soft 404 signals", () => {
    const issues = evaluatePages(
      [
        page({ path: "/a", canonical: "https://x.test/other", title: "A", description: "a" }),
        page({ path: "/b", canonical: "https://evil.test/b", title: "B", description: "b" }),
        page({ path: "/c", status: 404 }),
        page({ path: "/d", title: "Page not found", description: "d" }),
        page({ path: "/e", textLength: 40, title: "E", description: "e" }),
      ],
      "https://x.test",
    );
    const types = issues.map((i) => `${i.path}:${i.type}`);
    expect(types).toContain("/a:non_canonical");
    expect(types).toContain("/b:canonical_offsite");
    expect(types).toContain("/c:http_error");
    expect(types).toContain("/d:soft_404");
    expect(types).toContain("/e:soft_404");
  });

  it("does not treat real 404s as soft 404s", () => {
    expect(soft404Signal(404, { title: "Not found", h1Text: null, textLength: 0 })).toBeNull();
  });
});

describe("entity SEO checklist and approval", () => {
  const app = "https://x.test";
  it("blocks approval when description is missing", () => {
    const items = seoChecklist(readSeo({ title: "A reasonably descriptive page title here" }), "Fallback", app);
    expect(canApprove(items)).toBe(false);
  });
  it("blocks approval for an off-site canonical", () => {
    const items = seoChecklist(readSeo({ title: "A reasonably descriptive page title here", description: "d".repeat(100), canonical: "https://evil.test/x" }), "T", app);
    expect(items.find((i) => i.id === "canonical")?.status).toBe("fail");
    expect(canApprove(items)).toBe(false);
  });
  it("allows approval with warnings only", () => {
    const items = seoChecklist(readSeo({ title: "A reasonably descriptive page title here", description: "d".repeat(100) }), "T", app);
    expect(items.some((i) => i.status === "warn")).toBe(true);
    expect(canApprove(items)).toBe(true);
  });
});

describe("consent cookie", () => {
  it("round-trips and ignores unknown values", () => {
    const c = consentCookie("granted", true);
    expect(c).toContain("Secure");
    expect(parseConsent(c.split(";")[0]!)).toBe("granted");
    expect(parseConsent("epc_consent=garbage; a=b")).toBeNull();
    expect(parseConsent("")).toBeNull();
  });
});
