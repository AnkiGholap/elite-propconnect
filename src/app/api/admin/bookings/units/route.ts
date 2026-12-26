import { route, json, HttpError } from "@/server/security/api";
import { apiActor } from "../../_lib/guard";
import { listBookableUnits } from "@/server/services/bookings";

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  const projectId = new URL(req.url).searchParams.get("projectId");
  if (!projectId) throw new HttpError(422, "validation_error", "projectId is required", { projectId: "Required" });
  return json(await listBookableUnits(actor, projectId));
});
