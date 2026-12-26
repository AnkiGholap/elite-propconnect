import { describe, expect, it } from "vitest";
import { analyseRules, hasBlockingIssues, normalizePath, resolveWithRules, validateTarget, type RedirectRule } from "@/features/seo/redirects";

const APP = "https://www.example.com";
const rule = (id: string, from: string, to: string, enabled = true): RedirectRule => ({ id, from, to, status: 301, enabled });

describe("redirect loop detection", () => {
  it("flags a two-rule loop as blocking", () => {
    const issues = analyseRules([rule("a", "/a", "/b"), rule("b", "/b", "/a")]);
    expect(issues.some((i) => i.kind === "loop")).toBe(true);
    expect(hasBlockingIssues(issues)).toBe(true);
  });

  it("flags a longer cycle and a self redirect", () => {
    expect(analyseRules([rule("a", "/a", "/b"), rule("b", "/b", "/c"), rule("c", "/c", "/a")]).some((i) => i.kind === "loop")).toBe(true);
    expect(analyseRules([rule("a", "/a", "/a/")]).some((i) => i.kind === "self")).toBe(true);
  });

  it("reports chains as warnings, not errors", () => {
    const issues = analyseRules([rule("a", "/a", "/b"), rule("b", "/b", "/c")]);
    expect(issues.some((i) => i.kind === "chain" && i.severity === "warning")).toBe(true);
    expect(hasBlockingIssues(issues)).toBe(false);
  });

  it("flags duplicate sources and blocked prefixes", () => {
    expect(analyseRules([rule("a", "/x", "/y"), rule("b", "/x", "/z")]).some((i) => i.kind === "duplicate")).toBe(true);
    expect(analyseRules([rule("a", "/admin/users", "/y")]).some((i) => i.kind === "blocked")).toBe(true);
  });

  it("ignores paused rules when looking for loops", () => {
    expect(analyseRules([rule("a", "/a", "/b"), rule("b", "/b", "/a", false)])).toEqual([]);
  });

  it("never resolves into a loop", () => {
    expect(resolveWithRules([rule("a", "/a", "/b"), rule("b", "/b", "/a")], "/a")).toBeNull();
  });

  it("collapses chains to the final target", () => {
    expect(resolveWithRules([rule("a", "/a", "/b"), rule("b", "/b", "/c")], "/a/")).toEqual({ to: "/c", status: 301 });
  });
});

describe("redirect target safety", () => {
  it.each([
    "https://evil.example/phish",
    "//evil.example",
    "///evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "data:text/html,x",
    "https://www.example.com.evil.test/x",
    "https://user:pw@www.example.com/x",
    "http://localhost:3000/x",
    "/ok path",
    "/x\r\nSet-Cookie: a=b",
    "evil.example",
  ])("rejects %s", (t) => {
    expect(validateTarget(t, APP).ok).toBe(false);
  });

  it("accepts same-site paths and same-origin URLs, reducing them to paths", () => {
    expect(validateTarget("/projects/new-name", APP)).toEqual({ ok: true, target: "/projects/new-name" });
    expect(validateTarget("https://www.example.com/blog/x?a=1", APP)).toEqual({ ok: true, target: "/blog/x?a=1" });
  });

  it("normalises source paths", () => {
    expect(normalizePath("/a/b/?q=1")).toBe("/a/b");
    expect(normalizePath("/")).toBe("/");
    expect(normalizePath("//evil")).toBeNull();
    expect(normalizePath("/a/../b")).toBeNull();
  });
});
