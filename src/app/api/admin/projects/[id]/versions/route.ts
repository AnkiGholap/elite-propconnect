import { route, json } from "@/server/security/api";
import { apiActor } from "../../../_lib/guard";
import { getVersionSnapshot, listVersions } from "@/server/services/projects";

export const GET = route(async (req, { params }) => {
  const actor = await apiActor(req);
  const { id } = await params;
  const number = Number(new URL(req.url).searchParams.get("number"));
  if (Number.isInteger(number) && number > 0) return json(await getVersionSnapshot(actor, id!, number));
  return json({ items: await listVersions(actor, id!) });
});
