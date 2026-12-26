import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "@/components/cms/markdown";
import { markdownWordCount, parseMarkdown, safeHref } from "@/features/cms/markdown";

const render = (src: string) => renderToStaticMarkup(createElement(Markdown, { source: src }));

describe("markdown renderer XSS safety", () => {
  it("escapes raw HTML and script tags", () => {
    const html = render('<script>alert(1)</script> <img src=x onerror=alert(1)> **ok**');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("<strong>ok</strong>");
  });

  it.each(["javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "vbscript:x", "//evil.example/x", "java\tscript:alert(1)", "/\\evil.example"])("drops dangerous link target %j", (target) => {
    const html = render(`[click](${target})`);
    expect(html).not.toMatch(/href=/i);
    expect(html).toContain("click");
  });

  it("keeps safe links and hardens external ones", () => {
    const html = render("[a](https://example.com/x) [b](/projects) [c](mailto:hi@example.com)");
    expect(html).toContain('href="https://example.com/x"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).toContain('href="/projects"');
    expect(html).toContain('href="mailto:hi@example.com"');
  });

  it("cannot break out of attributes via link text or url", () => {
    const html = render('[x" onmouseover="alert(1)](https://example.com/a" onclick="b)');
    expect(html).not.toMatch(/<a[^>]* onmouseover=/);
    expect(html).not.toMatch(/<a[^>]* onclick=/);
  });

  it("treats html inside code spans and fences as text", () => {
    const html = render("`<b>x</b>`\n\n```\n<script>1</script>\n```");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<b>x");
  });

  it("does not render images", () => {
    expect(render("![alt](https://example.com/a.png)")).not.toContain("<img");
  });

  it("bounds nesting and survives pathological input", () => {
    const nasty = "*".repeat(5000) + "[".repeat(5000) + "](" + "(".repeat(5000);
    expect(() => render(nasty)).not.toThrow();
  });
});

describe("markdown parsing helpers", () => {
  it("parses headings, lists and quotes", () => {
    const blocks = parseMarkdown("# Title\n\n- a\n- b\n\n1. one\n2. two\n\n> quote");
    expect(blocks.map((b) => b.t)).toEqual(["h2", "ul", "ol", "quote"]);
  });
  it("counts words ignoring markup", () => {
    expect(markdownWordCount("## Hi there\n\n**bold** [link text](https://x.example) end")).toBe(6);
  });
  it("safeHref allow-list", () => {
    expect(safeHref("https://a.example")).toBe("https://a.example/");
    expect(safeHref("/ok")).toBe("/ok");
    expect(safeHref("ftp://a")).toBeNull();
  });
});
