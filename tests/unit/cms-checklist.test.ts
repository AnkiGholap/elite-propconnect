import { describe, expect, it } from "vitest";
import { checklistBlocks, localityChecklist, postChecklist, similarity, type Peer } from "@/features/cms/checklist";
import { localityContentSchema, pageContentSchema } from "@/features/cms/schema";

const words = (n: number, seed = "alpha") => Array.from({ length: n }, (_, i) => `${seed}${i}`).join(" ");

describe("content checklist", () => {
  it("blocks a thin post", () => {
    const items = postChecklist({ title: "Short", slug: "short", excerpt: "", body: "tiny" }, []);
    expect(checklistBlocks(items)).toBe(true);
    expect(items.find((i) => i.id === "length")?.status).toBe("fail");
  });

  it("passes a substantial unique post", () => {
    const items = postChecklist({ title: "How to read a RERA certificate", slug: "rera", excerpt: "A practical walk-through of the fields that matter on a RERA registration.", body: words(200) }, []);
    expect(checklistBlocks(items)).toBe(false);
  });

  it("blocks duplicate titles and duplicate SEO description", () => {
    const peers: Peer[] = [{ id: "1", title: "Same Title", summary: "", seoDescription: "dup desc" }];
    const items = postChecklist({ title: "same title", slug: "x", excerpt: "e".repeat(50), body: words(200) }, peers, { description: "Dup Desc" });
    expect(items.find((i) => i.id === "unique-title")?.status).toBe("fail");
    expect(items.find((i) => i.id === "unique-seo-description")?.status).toBe("fail");
  });

  it("blocks thin locality, missing hero alt and near-duplicate copy", () => {
    const base = localityContentSchema.parse({ city: "Pune", name: "Baner", slug: "baner", summary: words(60, "q"), gettingAround: words(70, "w"), livingHere: words(70, "e"), amenitiesAndSchools: words(70, "r"), investmentNotes: words(70, "t"), sourcesNote: "Site visit, March", bestFor: ["families"], heroImageKey: "public/x/abc.jpg", heroAlt: "" });
    const noAlt = localityChecklist(base, []);
    expect(noAlt.find((i) => i.id === "hero-alt")?.status).toBe("fail");
    const thin = localityChecklist({ ...base, heroAlt: "Skyline at dusk", gettingAround: "", livingHere: "", amenitiesAndSchools: "" }, []);
    expect(thin.find((i) => i.id === "sections")?.status).toBe("fail");
    const copy = [base.summary, base.gettingAround, base.livingHere, base.amenitiesAndSchools, base.investmentNotes].join(" ");
    const dup = localityChecklist({ ...base, heroAlt: "Skyline at dusk" }, [{ id: "p", title: "Wakad, Pune", summary: copy }]);
    expect(dup.find((i) => i.id === "not-duplicate")?.status).toBe("fail");
    expect(checklistBlocks(localityChecklist({ ...base, heroAlt: "Skyline at dusk" }, []))).toBe(false);
  });

  it("similarity is 1 for identical and low for different text", () => {
    expect(similarity(words(30), words(30))).toBe(1);
    expect(similarity(words(30, "a"), words(30, "b"))).toBe(0);
  });
});

describe("content schemas", () => {
  it("rejects unsafe cta links and bad slugs", () => {
    expect(pageContentSchema.safeParse({ title: "Page", slug: "p", sections: [{ type: "cta", heading: "h", label: "l", href: "javascript:alert(1)" }] }).success).toBe(false);
    expect(pageContentSchema.safeParse({ title: "Page", slug: "Bad Slug", sections: [] }).success).toBe(false);
  });
  it("only accepts public hero image keys", () => {
    const r = localityContentSchema.safeParse({ city: "Pune", name: "Baner", slug: "baner", heroImageKey: "private/x/a.jpg" });
    expect(r.success).toBe(false);
  });
});
