import { route, json } from "@/server/security/api";
import { sessionActor } from "@/features/partners/http";
import { getPartnerDashboard } from "@/features/partners/workspace";

export const GET = route(async () => json(await getPartnerDashboard(await sessionActor())));
