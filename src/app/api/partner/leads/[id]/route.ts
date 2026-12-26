import { route, json } from "@/server/security/api";
import { sessionActor } from "@/features/partners/http";
import { getPartnerLead } from "@/server/services/leads";

export const GET = route(async (_req, { params }) => json(await getPartnerLead(await sessionActor(), (await params).id!)));
