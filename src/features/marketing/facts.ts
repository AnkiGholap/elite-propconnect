import type { PublicProject } from "@/features/projects/schema";
import { formatPaise } from "@/lib/format";

export type MediaRef = { storageKey: string; kind: string; alt: string; isHero: boolean };

/** Public-safe project facts derived only from an immutable published snapshot. */
export type ProjectFacts = {
  projectId: string;
  projectVersionId: string;
  versionNumber: number;
  slug: string;
  name: string;
  builderName: string;
  tagline: string;
  city: string;
  locality: string;
  constructionStatus: string;
  possessionDate: string | null;
  priceMinPaise: number | null;
  priceMaxPaise: number | null;
  reraNumber: string | null;
  reraAuthority: string | null;
  reraDisclaimer: string;
  pricingDisclaimer: string;
  configurations: string[];
  amenities: string[];
  media: MediaRef[];
};

export function factsFromSnapshot(meta: { projectId: string; projectVersionId: string; versionNumber: number; slug: string; builderName: string }, p: PublicProject): ProjectFacts {
  const prices = p.configurations.flatMap((c) => [c.priceMinPaise, c.priceMaxPaise]).filter((n): n is number => n !== null);
  return {
    ...meta,
    name: p.name,
    tagline: p.tagline,
    city: p.location.city,
    locality: p.location.locality,
    constructionStatus: p.constructionStatus,
    possessionDate: p.possessionDate,
    priceMinPaise: prices.length ? Math.min(...prices) : null,
    priceMaxPaise: prices.length ? Math.max(...prices) : null,
    reraNumber: p.regulatory.reraNumber,
    reraAuthority: p.regulatory.reraAuthority,
    reraDisclaimer: p.regulatory.disclaimer,
    pricingDisclaimer: p.pricing.disclaimer,
    configurations: p.configurations.map((c) => c.label),
    amenities: p.amenities,
    media: p.media
      .filter((m) => m.kind === "PHOTO" || m.kind === "RENDER" || m.kind === "ILLUSTRATION")
      .map((m) => ({ storageKey: m.storageKey, kind: m.kind, alt: m.alt, isHero: m.isHero })),
  };
}

const FACT_LABELS: [keyof ProjectFacts, string][] = [
  ["name", "project name"],
  ["priceMinPaise", "starting price"],
  ["priceMaxPaise", "maximum price"],
  ["reraNumber", "RERA number"],
  ["reraAuthority", "RERA authority"],
  ["possessionDate", "possession date"],
  ["constructionStatus", "construction status"],
  ["pricingDisclaimer", "pricing disclaimer"],
  ["reraDisclaimer", "RERA disclaimer"],
];

export type StaleVerdict = { stale: false } | { stale: true; reason: string };

/** Compares the facts a creative was built from with the project's current published facts. `current` null means the project is no longer published. */
export function detectStale(used: ProjectFacts, current: ProjectFacts | null): StaleVerdict {
  if (!current) return { stale: true, reason: "The project is no longer published. Its content must not be advertised until it is live again." };
  if (current.projectVersionId === used.projectVersionId) return { stale: false };
  const changed = FACT_LABELS.filter(([k]) => JSON.stringify(used[k]) !== JSON.stringify(current[k])).map(([, label]) => label);
  const detail = changed.length ? `Changed: ${changed.join(", ")}.` : "Published content was revised.";
  const price = current.priceMinPaise !== used.priceMinPaise ? ` Price was ${formatPaise(used.priceMinPaise)}, now ${formatPaise(current.priceMinPaise)}.` : "";
  return { stale: true, reason: `Project republished (version ${used.versionNumber} to ${current.versionNumber}). ${detail}${price}`.trim() };
}
