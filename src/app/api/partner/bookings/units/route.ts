import { route, json, HttpError } from "@/server/security/api";
import { queryOf, sessionActor } from "@/features/partners/http";
import { listBookableUnits } from "@/server/services/bookings";

export const GET = route(async (req) => {
  const projectId = queryOf(req).projectId;
  if (!projectId) throw new HttpError(422, "validation_error", "projectId is required", { projectId: "Required" });
  return json(await listBookableUnits(await sessionActor(), projectId));
});
