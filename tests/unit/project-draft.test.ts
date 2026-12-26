import { describe, expect, it } from "vitest";
import { assetKeyIssues, draftInputSchema, emptyDraft, previewFor, sameContent, validateDraft } from "@/features/projects/draft";
import { availableActions } from "@/features/projects/workflow";
import { escapeCell, importRowSchema, parseCsv, rupeesToPaiseString, toCsv } from "@/features/inventory/csv";
import type { Actor } from "@/server/permissions";

const actor = (roles: Actor["roles"], userId = "u1"): Actor => ({ userId, roles, builderOrgIds: [], partnerId: null, partnerApproved: false, mfa: true });

function complete() {
  const d = emptyDraft("b1", "Alpha Residences");
  d.location = { ...d.location, city: "Pune", locality: "Baner", state: "Maharashtra" };
  d.regulatory = { ...d.regulatory, reraNumber: "P1", reraAuthority: "MahaRERA" };
  d.configurations = [{ type: "APARTMENT", bedrooms: 2, label: "2 BHK", carpetAreaSqft: 900, priceMinPaise: 1, priceMaxPaise: 2 }];
  d.media = [{ storageKey: "public/project-media/a.jpg", kind: "PHOTO", alt: "Living room", isHero: true }];
  d.seo = { title: "Alpha", description: "Alpha in Baner", noindex: false };
  return d;
}

describe("draft validation", () => {
  it("accepts an incomplete draft for saving but reports completeness issues", () => {
    const d = emptyDraft("b1", "Alpha Residences");
    const v = validateDraft(d);
    expect(v.valid).toBe(false);
    expect(v.issues.map((i) => i.path)).toContain("location.city");
  });

  it("separates schema validity from publish blockers", () => {
    const d = complete();
    d.regulatory.reraNumber = null;
    const v = validateDraft(d);
    expect(v.valid).toBe(true);
    expect(v.publishable).toBe(false);
    expect(v.blockers.join(" ")).toMatch(/RERA/);
    expect(validateDraft(complete()).publishable).toBe(true);
  });

  it("requires coordinates to be verified before publish", () => {
    const d = complete();
    d.location.latitude = 18.5;
    d.location.longitude = 73.8;
    expect(validateDraft(d).blockers.join(" ")).toMatch(/verified/);
  });

  it("strips unknown keys from input (no mass assignment)", () => {
    const parsed = draftInputSchema.parse({ ...emptyDraft("b1", "Alpha"), status: "PUBLISHED", publishedAt: "x" });
    expect(parsed).not.toHaveProperty("status");
  });

  it("hides private fields from public and partner previews", () => {
    const d = { ...complete(), partnerTerms: "terms", privateNotes: "secret" };
    d.documents = [
      { title: "a", storageKey: "public/x.pdf", mimeType: "application/pdf", visibility: "PUBLIC" },
      { title: "b", storageKey: "private/y.pdf", mimeType: "application/pdf", visibility: "PARTNER" },
      { title: "c", storageKey: "private/z.pdf", mimeType: "application/pdf", visibility: "INTERNAL" },
    ];
    const pub = previewFor("PUBLIC", d) as Record<string, unknown>;
    expect(pub).not.toHaveProperty("partnerTerms");
    expect(pub).not.toHaveProperty("privateNotes");
    expect((pub.documents as unknown[]).length).toBe(1);
    const partner = previewFor("PARTNER", d) as Record<string, unknown>;
    expect(partner).toHaveProperty("partnerTerms");
    expect(partner).not.toHaveProperty("privateNotes");
    expect((partner.documents as unknown[]).length).toBe(2);
    expect(previewFor("ADMIN", d)).toHaveProperty("privateNotes");
  });

  it("flags asset keys in the wrong bucket", () => {
    const d = complete();
    d.media[0]!.storageKey = "private/x.jpg";
    d.documents = [{ title: "a", storageKey: "private/a.pdf", mimeType: "application/pdf", visibility: "PUBLIC" }];
    expect(Object.keys(assetKeyIssues(d))).toEqual(["media.0.storageKey", "documents.0.storageKey"]);
    expect(assetKeyIssues(complete())).toEqual({});
  });

  it("compares content regardless of key order", () => {
    expect(sameContent({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 })).toBe(true);
    expect(sameContent({ a: 1 }, { a: 2 })).toBe(false);
  });
});

describe("workflow actions", () => {
  const facts = { stage: "IN_REVIEW" as const, isLive: false, dirty: false, valid: true, blockers: [], builderActive: true, submittedById: "u1" };

  it("shows approve only to a different reviewer", () => {
    expect(availableActions(actor(["SUPER_ADMIN"], "u1"), facts).approve.allowed).toBe(false);
    expect(availableActions(actor(["SUPER_ADMIN"], "u2"), facts).approve.allowed).toBe(true);
    expect(availableActions(actor(["PROJECT_EDITOR"], "u2"), facts).approve.allowed).toBe(false);
  });

  it("disables publish with blockers and surfaces the reason", () => {
    const a = availableActions(actor(["SUPER_ADMIN"], "u2"), { ...facts, stage: "APPROVED", blockers: ["RERA registration number is required"] });
    expect(a.publish.allowed).toBe(false);
    expect(a.publish.reason).toMatch(/RERA/);
  });

  it("disables submit when invalid and save when in review", () => {
    const a = availableActions(actor(["PROJECT_EDITOR"], "u9"), { ...facts, stage: "DRAFT", valid: false });
    expect(a.submit.allowed).toBe(false);
    expect(availableActions(actor(["PROJECT_EDITOR"], "u9"), facts).save.allowed).toBe(false);
  });
});

describe("inventory csv", () => {
  it("escapes formula-injection prefixes", () => {
    for (const v of ["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"]) expect(escapeCell(v)).toBe(`'${v}`);
    expect(escapeCell("A101")).toBe("A101");
    expect(escapeCell(null)).toBe("");
  });

  it("quotes cells with delimiters and escapes within them", () => {
    expect(toCsv(["a", "b"], [["x,y", '=cmd|"z"']])).toBe('a,b\r\n"x,y","\'=cmd|""z"""\r\n');
  });

  it("parses rows, strips escape quotes and rejects missing code column", () => {
    const ok = parseCsv("Code, Tower\nA1,T1\n'-5,T2\n");
    expect(ok.rows).toEqual([{ code: "A1", tower: "T1" }, { code: "-5", tower: "T2" }]);
    expect(parseCsv("tower\nT1").error).toMatch(/code/);
  });

  it("validates import rows and converts rupees to paise exactly", () => {
    expect(importRowSchema.safeParse({ code: "A1", price_rupees: "1,25,000.50", status: "hold" }).data).toMatchObject({ price_rupees: "125000.50", status: "HOLD" });
    expect(importRowSchema.safeParse({ code: "", floor: "x", status: "SOLD" }).success).toBe(false);
    expect(rupeesToPaiseString("125000.5")).toBe(12_500_050n);
    expect(rupeesToPaiseString("7")).toBe(700n);
  });
});
