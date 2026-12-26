import { route, json, notFound } from "@/server/security/api";
import { apiActor, ctxOf } from "../../../../admin/_lib/guard";
import { recheckProvider } from "@/server/services/marketing-connections";
import { PROVIDER_KEYS, type ProviderKey } from "@/features/marketing/constants";

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { provider } = await params;
  if (!PROVIDER_KEYS.includes(provider as ProviderKey)) throw notFound("Provider");
  return json(await recheckProvider(actor, provider as ProviderKey, ctxOf(req, requestId)));
});
