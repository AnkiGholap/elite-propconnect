import { describe, expect, it } from "vitest";
import { safeNext } from "@/app/(auth)/_lib/safe-next";

describe("safeNext", () => {
  it("keeps same-origin relative paths", () => {
    expect(safeNext("/admin")).toBe("/admin");
    expect(safeNext("/search?city=Pune&bhk=2")).toBe("/search?city=Pune&bhk=2");
  });

  it("falls back for missing values", () => {
    expect(safeNext(undefined)).toBe("/continue");
    expect(safeNext(null)).toBe("/continue");
    expect(safeNext("")).toBe("/continue");
    expect(safeNext(undefined, "/x")).toBe("/x");
  });

  it("blocks absolute, protocol-relative and scheme URLs", () => {
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "data:text/html,x", "evil.example", "/\t/evil.example"]) {
      expect(safeNext(bad)).toBe("/continue");
    }
  });

  it("blocks control characters and oversized values", () => {
    expect(safeNext("/ok\r\nSet-Cookie: a=b")).toBe("/continue");
    expect(safeNext("/" + "a".repeat(600))).toBe("/continue");
  });

  it("uses the first value of repeated parameters", () => {
    expect(safeNext(["/partner", "https://evil.example"])).toBe("/partner");
    expect(safeNext(["https://evil.example", "/partner"])).toBe("/continue");
  });
});
