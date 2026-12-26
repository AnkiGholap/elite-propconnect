export type ScoreInput = {
  hasPhone: boolean;
  hasEmail: boolean;
  projectInterestCount: number;
  hasBudget: boolean;
  hasConfiguration: boolean;
  hasLocationPreference: boolean;
  timeline: "IMMEDIATE" | "3M" | "6M" | "12M" | "EXPLORING" | null;
  status: string;
};

/**
 * Transparent, non-sensitive lead score (0-100). Only completeness of the enquiry,
 * stated intent and pipeline progress contribute. No personal attribute (name, gender,
 * religion, caste, age, family, nationality) or inferred trait is ever used.
 *   contactability: phone 15, email 10
 *   intent: projects of interest (1 -> 10, 2+ -> 15), budget 10, configuration 5, location 5
 *   timeline: immediate 20, 3 months 15, 6 months 10, 12 months 5
 *   progress: qualified 10, site visit 15, negotiation 20, booked 20
 */
export function computeLeadScore(i: ScoreInput): number {
  let s = 0;
  if (i.hasPhone) s += 15;
  if (i.hasEmail) s += 10;
  if (i.projectInterestCount >= 2) s += 15;
  else if (i.projectInterestCount === 1) s += 10;
  if (i.hasBudget) s += 10;
  if (i.hasConfiguration) s += 5;
  if (i.hasLocationPreference) s += 5;
  s += { IMMEDIATE: 20, "3M": 15, "6M": 10, "12M": 5, EXPLORING: 0 }[i.timeline ?? "EXPLORING"];
  s += ({ QUALIFIED: 10, SITE_VISIT: 15, NEGOTIATION: 20, BOOKED: 20 } as Record<string, number>)[i.status] ?? 0;
  return Math.max(0, Math.min(100, s));
}
