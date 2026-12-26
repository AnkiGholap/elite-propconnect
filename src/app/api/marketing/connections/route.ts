import { route, json } from "@/server/security/api";
import { apiActor } from "../../admin/_lib/guard";
import { listProviders } from "@/server/services/marketing-connections";

export const GET = route(async (req) => json({ providers: await listProviders(await apiActor(req)) }));
