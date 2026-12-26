import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { parseSearchLenient, parseSearchStrict, serializeSearch } from "@/features/public/search-params";

describe("public search params", () => {
  it("parses a full valid query", () => {
    const s = parseSearchStrict(
      new URLSearchParams("q=garden&city=Pune&type=APARTMENT&bedrooms=3&budgetMin=100&budgetMax=900&amenities=Gym,Pool&bbox=73,18,74,19&sort=price_asc&limit=5"),
    );
    expect(s).toMatchObject({ q: "garden", city: "Pune", type: "APARTMENT", bedrooms: 3, budgetMin: 100, budgetMax: 900, amenities: ["Gym", "Pool"], bbox: [73, 18, 74, 19], sort: "price_asc", limit: 5 });
  });
  it("rejects invalid values strictly", () => {
    expect(() => parseSearchStrict({ budgetMin: "abc" })).toThrow(ZodError);
    expect(() => parseSearchStrict({ type: "CASTLE" })).toThrow(ZodError);
    expect(() => parseSearchStrict({ limit: "500" })).toThrow(ZodError);
    expect(() => parseSearchStrict({ bbox: "10,10,5,5" })).toThrow(ZodError);
    expect(() => parseSearchStrict({ budgetMin: "900", budgetMax: "100" })).toThrow(ZodError);
  });
  it("drops invalid fields leniently for shareable URLs", () => {
    const s = parseSearchLenient({ city: "Pune", type: "CASTLE", budgetMin: "x", bedrooms: "2", unknown: "1" });
    expect(s).toEqual({ city: "Pune", bedrooms: 2 });
  });
  it("round-trips through canonical serialisation", () => {
    const s = parseSearchLenient({ city: "Pune", sort: "relevance", amenities: "Gym,Pool" });
    expect(serializeSearch(s).toString()).toBe("city=Pune&amenities=Gym%2CPool");
  });
});
