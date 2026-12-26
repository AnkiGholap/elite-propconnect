import { route, json } from "@/server/security/api";
import { apiActor } from "@/app/api/admin/_lib/guard";
import { builderDashboard } from "@/server/services/builder-portal";

export const GET = route(async (req) => json(await builderDashboard(await apiActor(req))));
