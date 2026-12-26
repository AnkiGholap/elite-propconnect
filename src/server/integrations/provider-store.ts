import "server-only";
import type { Channel } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import type { ProviderKey } from "@/features/marketing/constants";
import { decryptSecret, encryptSecret, needsRotation } from "./crypto";
import type { ConnectionState, Credential, HealthState, IntegrationStatus, StateReader } from "./provider";

const PROVIDER_CHANNELS: Record<ProviderKey, Channel[]> = {
  meta: ["INSTAGRAM", "FACEBOOK"],
  whatsapp: [],
  google_ads: [],
};

export const dbStateReader: StateReader = {
  async health(provider): Promise<HealthState | null> {
    const row = await db.integrationConnection.findUnique({ where: { provider } });
    return row ? { status: row.status, detail: row.detail, lastCheckedAt: row.lastCheckedAt } : null;
  },
  async connections(provider): Promise<ConnectionState[]> {
    const channels = PROVIDER_CHANNELS[provider];
    if (channels.length === 0) return [];
    const rows = await db.socialConnection.findMany({ where: { channel: { in: channels } }, orderBy: { createdAt: "asc" } });
    return rows.map((r) => ({
      id: r.id,
      channel: r.channel,
      externalId: r.externalId,
      accountLabel: r.accountLabel,
      scopes: r.scopes,
      status: r.status,
      tokenExpiresAt: r.tokenExpiresAt,
    }));
  },
};

export async function recordHealth(provider: ProviderKey, status: IntegrationStatus, detail: string | null) {
  const now = new Date();
  const row = await db.integrationConnection.upsert({
    where: { provider },
    create: { provider, status, detail, lastCheckedAt: now },
    update: { status, detail, lastCheckedAt: now },
  });
  await db.integrationSyncRun.create({ data: { connectionId: row.id, ok: status === "CONNECTED", detail, finishedAt: now } });
}

const aadFor = (connectionKey: string) => `social_connection:${connectionKey}`;

/** Inserts or refreshes an authorised account. The token is encrypted before it reaches the database. */
export async function saveSocialConnection(input: {
  channel: Channel;
  externalId: string;
  label: string;
  accessToken: string;
  expiresAt: Date | null;
  scopes: string[];
}) {
  const aad = aadFor(`${input.channel}:${input.externalId}`);
  const data = {
    accountLabel: input.label,
    encryptedToken: encryptSecret(input.accessToken, aad),
    tokenExpiresAt: input.expiresAt,
    scopes: input.scopes,
    status: "CONNECTED" as const,
    lastCheckedAt: new Date(),
  };
  return db.socialConnection.upsert({
    where: { channel_externalId: { channel: input.channel, externalId: input.externalId } },
    create: { channel: input.channel, externalId: input.externalId, ...data },
    update: data,
  });
}

/** Returns the decrypted credential for the first usable account on a channel, or null. Expired tokens are never returned. */
export async function getCredential(channel: Channel, opts: { externalIdPrefix?: string; externalId?: string } = {}): Promise<{ credential: Credential; connectionId: string; scopes: string[] } | null> {
  const rows = await db.socialConnection.findMany({
    where: { channel, status: "CONNECTED", encryptedToken: { not: null }, ...(opts.externalId ? { externalId: opts.externalId } : opts.externalIdPrefix ? { externalId: { startsWith: opts.externalIdPrefix } } : { NOT: { externalId: { startsWith: "user:" } } }) },
    orderBy: { createdAt: "asc" },
  });
  const now = Date.now();
  for (const r of rows) {
    if (!r.externalId || !r.encryptedToken) continue;
    if (r.tokenExpiresAt && r.tokenExpiresAt.getTime() <= now) continue;
    const aad = aadFor(`${r.channel}:${r.externalId}`);
    const accessToken = decryptSecret(r.encryptedToken, aad);
    if (needsRotation(r.encryptedToken)) await db.socialConnection.update({ where: { id: r.id }, data: { encryptedToken: encryptSecret(accessToken, aad) } });
    return { credential: { accessToken, externalId: r.externalId.replace(/^(user|page|ig):/, "") }, connectionId: r.id, scopes: r.scopes };
  }
  return null;
}

export async function markConnection(id: string, status: IntegrationStatus) {
  await db.socialConnection.update({ where: { id }, data: { status, lastCheckedAt: new Date() } });
}
