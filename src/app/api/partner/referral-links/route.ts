import { route, json } from "@/server/security/api";
import { readJson, reqCtx, sessionActor } from "@/features/partners/http";
import { createReferralLink, listReferralLinks } from "@/features/partners/workspace";

export const GET = route(async () => json({ items: await listReferralLinks(await sessionActor()) }));

export const POST = route(async (req, { requestId }) => {
  const actor = await sessionActor();
  return json(await createReferralLink(actor, await readJson(req), reqCtx(req, requestId)), { status: 201 });
});
