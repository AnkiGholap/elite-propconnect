import { route, json } from "@/server/security/api";
import { apiActor } from "@/app/api/admin/_lib/guard";
import { listBuilderClaims } from "@/server/services/builder-portal";

export const GET = route(async (req) => json({ items: await listBuilderClaims(await apiActor(req)) }));
