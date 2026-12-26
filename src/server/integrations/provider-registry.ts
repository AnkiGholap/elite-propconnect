import "server-only";
import type { ProviderKey } from "@/features/marketing/constants";
import { GoogleAdsRestAdapter } from "./google-ads/adapter";
import { MetaGraphAdapter } from "./meta/adapter";
import type { GoogleAdsAdapter, IntegrationStatus, MetaAdapter, ProviderAdapter, WhatsAppAdapter } from "./provider";
import { ProviderUnavailableError } from "./provider";
import { WhatsAppCloudAdapter } from "./whatsapp/adapter";

type Adapters = { meta: MetaAdapter; whatsapp: WhatsAppAdapter; google_ads: GoogleAdsAdapter };

let real: Adapters | null = null;
let override: Partial<Adapters> = {};

function realAdapters(): Adapters {
  return (real ??= { meta: new MetaGraphAdapter(), whatsapp: new WhatsAppCloudAdapter(), google_ads: new GoogleAdsRestAdapter() });
}

export function getProvider<K extends ProviderKey>(key: K): Adapters[K] {
  return (override[key] ?? realAdapters()[key]) as Adapters[K];
}

/** Replaces adapters with in-memory mocks. Refuses to run outside the test environment. */
export function setProviderOverridesForTests(next: Partial<Adapters>) {
  if (process.env.NODE_ENV !== "test") throw new Error("Provider overrides are only available in tests");
  override = next;
}
export const clearProviderOverridesForTests = () => {
  override = {};
};

/** Resolves the adapter only when it is CONNECTED; otherwise throws a 409 carrying the exact reason. */
export async function requireConnected<K extends ProviderKey>(key: K): Promise<Adapters[K]> {
  const adapter = getProvider(key) as ProviderAdapter;
  const s = await adapter.status();
  if (s.status !== "CONNECTED") throw new ProviderUnavailableError(key, s.status as IntegrationStatus, s.reason ?? `The ${key} integration is ${s.status}.`);
  return adapter as Adapters[K];
}
