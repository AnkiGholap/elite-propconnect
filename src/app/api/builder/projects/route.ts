import { route, json } from "@/server/security/api";
import { apiActor } from "@/app/api/admin/_lib/guard";
import { listBuilderProjects } from "@/server/services/builder-portal";

export const GET = route(async (req) => json({ items: await listBuilderProjects(await apiActor(req)) }));
