import { projectDraftSchema, type ProjectDraft } from "@/features/projects/schema";

/**
 * Partner-visible projection of a published snapshot. Includes `partnerTerms` and PARTNER/PUBLIC documents;
 * never `privateNotes` or INTERNAL documents. Built by explicit allow-list so new snapshot fields stay hidden by default.
 */
export function toPartnerProject(s: ProjectDraft) {
  return {
    name: s.name,
    slug: s.slug ?? null,
    tagline: s.tagline,
    description: s.description,
    constructionStatus: s.constructionStatus,
    possessionDate: s.possessionDate,
    location: { city: s.location.city, locality: s.location.locality, state: s.location.state },
    regulatory: { reraNumber: s.regulatory.reraNumber, reraAuthority: s.regulatory.reraAuthority, disclaimer: s.regulatory.disclaimer },
    pricingDisclaimer: s.pricing.disclaimer,
    configurations: s.configurations.map((c) => ({
      type: c.type,
      bedrooms: c.bedrooms,
      label: c.label,
      carpetAreaSqft: c.carpetAreaSqft,
      priceMinPaise: c.priceMinPaise,
      priceMaxPaise: c.priceMaxPaise,
    })),
    amenities: s.amenities,
    partnerTerms: s.partnerTerms,
    documents: s.documents
      .map((d, index) => ({ index, title: d.title, mimeType: d.mimeType, visibility: d.visibility }))
      .filter((d) => d.visibility !== "INTERNAL"),
  };
}
export type PartnerProject = ReturnType<typeof toPartnerProject> & { id: string; publishedAt: Date | null };

export function parseSnapshot(raw: unknown): ProjectDraft | null {
  const r = projectDraftSchema.safeParse(raw);
  return r.success ? r.data : null;
}
