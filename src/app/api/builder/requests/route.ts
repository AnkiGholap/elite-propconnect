import { route, json } from "@/server/security/api";
import { apiActor } from "@/app/api/admin/_lib/guard";
import { listBuilderRequests } from "@/server/services/builder-portal";

export const GET = route(async (req) => json({ items: await listBuilderRequests(await apiActor(req), { status: new URL(req.url).searchParams.get("status") ?? undefined }) }));
