import { describe, expect, it } from "vitest";
import { projectDraftSchema, toPublicSnapshot } from "@/features/projects/schema";
import { matchesFilters, summarize, type PublishedRecord } from "@/features/public/project-view";

const draft = projectDraftSchema.parse({
  name: "Itest Residency",
  builderId: "b1",
  constructionStatus: "NEW_LAUNCH",
  possessionDate: "2028-06",
  location: { city: "Pune", locality: "Baner", state: "Maharashtra", latitude: 18.55, longitude: 73.78, coordsVerified: true },
  regulatory: { reraNumber: "R-1", reraAuthority: "Authority" },
  configurations: [
    { type: "APARTMENT", bedrooms: 2, label: "2 BHK", priceMinPaise: 800_000_000, priceMaxPaise: 1_000_000_000 },
    { type: "APARTMENT", bedrooms: 3, label: "3 BHK", priceMinPaise: 1_400_000_000, priceMaxPaise: 1_800_000_000 },
  ],
  amenities: ["Gym", "Pool"],
  media: [{ storageKey: "public/x.jpg", kind: "RENDER", alt: "Render", isHero: true }],
  documents: [
    { title: "Brochure", storageKey: "public/b.pdf", mimeType: "application/pdf", visibility: "PUBLIC" },
    { title: "Partner deck", storageKey: "private/p.pdf", mimeType: "application/pdf", visibility: "PARTNER" },
  ],
  pricing: {},
  seo: { title: "t", description: "d" },
  partnerTerms: "SECRET-PARTNER-TERMS",
  privateNotes: "SECRET-NOTES",
});

const rec: PublishedRecord = { slug: "itest-residency", builder: { name: "B", slug: "b" }, publishedAt: new Date("2026-01-01"), project: toPublicSnapshot(draft) };

describe("toPublicSnapshot", () => {
  it("never leaks private fields or non-public documents", () => {
    const json = JSON.stringify(rec.project) + JSON.stringify(summarize(rec));
    expect(json).not.toContain("SECRET");
    expect(json).not.toContain("partnerTerms");
    expect(json).not.toContain("privateNotes");
    expect(json).not.toContain("private/p.pdf");
    expect(rec.project.documents).toHaveLength(1);
  });
  it("only exposes coordinates that are verified", () => {
    expect(summarize(rec).coords).toEqual({ lat: 18.55, lng: 73.78 });
    const unverified = { ...rec, project: toPublicSnapshot({ ...draft, location: { ...draft.location, coordsVerified: false } }) };
    expect(summarize(unverified).coords).toBeNull();
  });
});

describe("matchesFilters", () => {
  it("matches text, city and builder", () => {
    expect(matchesFilters(rec, { q: "baner resid" })).toBe(true);
    expect(matchesFilters(rec, { q: "nowhere" })).toBe(false);
    expect(matchesFilters(rec, { city: "pune" })).toBe(true);
    expect(matchesFilters(rec, { builder: "other" })).toBe(false);
  });
  it("applies bedrooms, type and budget on the same configuration", () => {
    expect(matchesFilters(rec, { bedrooms: 3, budgetMax: 1_000_000_000 })).toBe(false);
    expect(matchesFilters(rec, { bedrooms: 2, budgetMax: 1_000_000_000 })).toBe(true);
    expect(matchesFilters(rec, { bedrooms: 4 })).toBe(false);
    expect(matchesFilters(rec, { type: "VILLA" })).toBe(false);
  });
  it("handles possession, amenities, status and bbox", () => {
    expect(matchesFilters(rec, { possession: "2028-12" })).toBe(true);
    expect(matchesFilters(rec, { possession: "2027-01" })).toBe(false);
    expect(matchesFilters(rec, { amenities: ["gym"] })).toBe(true);
    expect(matchesFilters(rec, { amenities: ["gym", "spa"] })).toBe(false);
    expect(matchesFilters(rec, { status: "READY_TO_MOVE" })).toBe(false);
    expect(matchesFilters(rec, { bbox: [73, 18, 74, 19] })).toBe(true);
    expect(matchesFilters(rec, { bbox: [70, 10, 71, 11] })).toBe(false);
  });
});
