import { route, json } from "@/server/security/api";
import { sessionActor } from "@/features/partners/http";
import { listPartnerClaims } from "@/server/services/commissions";

export const GET = route(async () => json(await listPartnerClaims(await sessionActor())));
