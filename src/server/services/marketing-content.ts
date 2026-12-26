import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { authorize, type Actor } from "@/server/permissions";
import { HttpError, conflict, notFound } from "@/server/security/api";
import { getStorage } from "@/server/storage";
import { createCreativeSchema, generateContentSchema } from "@/features/marketing/schema";
import type { CreativeFormat } from "@/features/marketing/constants";
import { generateContent, type GeneratedContent } from "@/features/marketing/template";
import { postUtmKey, sameOrigin, withUtm } from "@/features/marketing/utm";
import { getAiTextProvider } from "@/features/marketing/ai";
import type { ProjectFacts } from "@/features/marketing/facts";
import { channelUtm, loadCurrentFacts, siteOrigin, type Ctx } from "./marketing-shared";

export type PublishedProjectOption = {
  id: string;
  name: string;
  slug: string;
  city: string;
  locality: string;
  builderName: string;
  projectVersionId: string;
  versionNumber: number;
  priceMinPaise: number | null;
  reraNumber: string | null;
  hero: { storageKey: string; alt: string; kind: string } | null;
};

/** Published projects available for marketing. Only public-safe fields from the published snapshot are returned. */
export async function listPublishedProjects(actor: Actor | null): Promise<PublishedProjectOption[]> {
  authorize(actor, "marketing:read");
  const rows = await db.project.findMany({
    where: { status: "PUBLISHED", deletedAt: null, slug: { not: null }, publishedVersionId: { not: null }, builder: { active: true } },
    select: { id: true },
    orderBy: { publishedAt: "desc" },
    take: 200,
  });
  const out: PublishedProjectOption[] = [];
  for (const r of rows) {
    const f = await loadCurrentFacts(r.id);
    if (!f) continue;
    const hero = f.media.find((m) => m.isHero) ?? f.media[0] ?? null;
    out.push({
      id: f.projectId,
      name: f.name,
      slug: f.slug,
      city: f.city,
      locality: f.locality,
      builderName: f.builderName,
      projectVersionId: f.projectVersionId,
      versionNumber: f.versionNumber,
      priceMinPaise: f.priceMinPaise,
      reraNumber: f.reraNumber,
      hero: hero ? { storageKey: hero.storageKey, alt: hero.alt, kind: hero.kind } : null,
    });
  }
  return out;
}

export type ContentDraft = {
  facts: ProjectFacts;
  content: GeneratedContent;
  ai: { available: false; reason: string };
};

export async function generateProjectContent(actor: Actor | null, raw: unknown): Promise<ContentDraft> {
  authorize(actor, "marketing:draft");
  const input = generateContentSchema.parse(raw);
  const facts = await loadCurrentFacts(input.projectId);
  if (!facts) throw conflict("This project is not published, so no marketing content can be generated from it.");
  const utm = channelUtm(input.channel === "WHATSAPP" ? "WHATSAPP_CHANNEL" : input.channel);
  const content = generateContent({
    facts,
    objective: input.objective,
    locale: input.locale,
    format: input.format as CreativeFormat,
    siteOrigin: siteOrigin(),
    utmSource: utm.source,
    utmMedium: utm.medium,
    creativeKey: "draft",
  });
  return { facts, content, ai: getAiTextProvider() };
}

export async function createCreative(actor: Actor | null, raw: unknown, ctx: Ctx = {}) {
  authorize(actor, "marketing:draft");
  const input = createCreativeSchema.parse(raw);
  const facts = await loadCurrentFacts(input.projectId);
  if (!facts) throw conflict("This project is not published, so it cannot be advertised.");
  if (facts.projectVersionId !== input.projectVersionId) throw conflict("The project was republished after this content was generated. Generate it again from the current version.");
  if (!sameOrigin(input.landingUrl, siteOrigin())) throw new HttpError(422, "validation_error", "Invalid input", { landingUrl: "The landing page must be on this site." });
  if (input.storageKey && !(await getStorage().get(input.storageKey))) throw new HttpError(422, "validation_error", "Invalid input", { storageKey: "The exported image was not found." });

  const id = randomUUID();
  const u = new URL(input.landingUrl);
  const landingUrl = withUtm(input.landingUrl, {
    source: u.searchParams.get("utm_source") ?? "social",
    medium: u.searchParams.get("utm_medium") ?? "organic_social",
    campaign: postUtmKey(id),
    content: input.format,
  });
  const creative = await db.creative.create({
    data: {
      id,
      projectId: input.projectId,
      projectVersionId: facts.projectVersionId,
      template: `${input.objective}:${input.locale}`,
      format: input.format,
      caption: input.caption,
      hashtags: input.hashtags,
      landingUrl,
      altText: input.altText,
      storageKey: input.storageKey,
      createdById: actor.userId,
    },
  });
  await audit({ actorId: actor.userId, action: "marketing.creative.create", resource: "creative", resourceId: creative.id, meta: { projectId: input.projectId, projectVersionId: facts.projectVersionId }, requestId: ctx.requestId, ip: ctx.ip });
  return creative;
}

export async function getCreative(actor: Actor | null, id: string) {
  authorize(actor, "marketing:read");
  const c = await db.creative.findUnique({ where: { id } });
  if (!c) throw notFound("Creative");
  return c;
}
