import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../_lib/guard";
import { addContact } from "@/server/services/builders";

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id } = await params;
  const body = await readJson(req, z.unknown());
  return json(await addContact(actor, id!, body, ctxOf(req, requestId)), { status: 201 });
});
