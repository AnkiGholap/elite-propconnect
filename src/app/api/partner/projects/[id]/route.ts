import { route, json } from "@/server/security/api";
import { sessionActor } from "@/features/partners/http";
import { getPartnerProject } from "@/server/services/partners";

export const GET = route(async (_req, { params }) => json(await getPartnerProject(await sessionActor(), (await params).id!)));
