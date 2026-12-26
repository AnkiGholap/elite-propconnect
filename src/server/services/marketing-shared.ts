import "server-only";
import { db } from "@/server/db";
import { projectDraftSchema, toPublicSnapshot } from "@/features/projects/schema";
import { factsFromSnapshot, type ProjectFacts } from "@/features/marketing/facts";
import { siteUrl } from "@/features/public/site";
import type { ProviderKey } from "@/features/marketing/constants";
import { HttpError } from "@/server/security/api";
import { requireConnected } from "@/server/integrations/provider-registry";
import { ProviderUnavailableError } from "@/server/integrations/provider";

export type Ctx = { requestId?: string | null; ip?: string | null };

function toFacts(row: { id: string; number: number; snapshot: unknown; projectId: string }, slug: string, builderName: string): ProjectFacts | null {
  const parsed = projectDraftSchema.safeParse(row.snapshot);
  if (!parsed.success) return null;
  return factsFromSnapshot({ projectId: row.projectId, projectVersionId: row.id, versionNumber: row.number, slug, builderName }, toPublicSnapshot(parsed.data));
}

/** Facts from the project's currently published snapshot, or null when it is not live. */
export async function loadCurrentFacts(projectId: string): Promise<ProjectFacts | null> {
  const p = await db.project.findFirst({
    where: { id: projectId, status: "PUBLISHED", deletedAt: null, slug: { not: null }, publishedVersionId: { not: null }, builder: { active: true } },
    select: { slug: true, builder: { select: { name: true } }, publishedVersion: { select: { id: true, number: true, snapshot: true, projectId: true } } },
  });
  if (!p?.slug || !p.publishedVersion) return null;
  return toFacts(p.publishedVersion, p.slug, p.builder.name);
}

/** Facts from one immutable version, regardless of whether it is still the published one. */
export async function loadVersionFacts(versionId: string): Promise<ProjectFacts | null> {
  const v = await db.projectVersion.findUnique({
    where: { id: versionId },
    select: { id: true, number: true, snapshot: true, projectId: true, project: { select: { slug: true, builder: { select: { name: true } } } } },
  });
  if (!v) return null;
  return toFacts(v, v.project.slug ?? "", v.project.builder.name);
}

export const siteOrigin = () => new URL(siteUrl()).origin;

/** Public URL of an uploaded asset, as an external provider would fetch it. */
export const publicAssetUrl = (storageKey: string) => `${siteOrigin()}/api/uploads/${storageKey.split("/").map(encodeURIComponent).join("/")}`;

export const channelUtm = (channel: string) =>
  channel === "INSTAGRAM"
    ? { source: "instagram", medium: "organic_social" }
    : channel === "FACEBOOK"
      ? { source: "facebook", medium: "organic_social" }
      : { source: "whatsapp", medium: "organic_social" };

/** Resolves a CONNECTED adapter, or throws HTTP 409 carrying the exact reason it is unavailable. */
export async function requireProvider<K extends ProviderKey>(key: K) {
  try {
    return await requireConnected(key);
  } catch (e) {
    if (e instanceof ProviderUnavailableError) throw new HttpError(409, "provider_unavailable", e.reason);
    throw e;
  }
}
