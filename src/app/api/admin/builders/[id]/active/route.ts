import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../_lib/guard";
import { setBuilderActive } from "@/server/services/builders";

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id } = await params;
  const { active } = await readJson(req, z.object({ active: z.boolean() }));
  await setBuilderActive(actor, id!, active, ctxOf(req, requestId));
  return json({ ok: true });
});
