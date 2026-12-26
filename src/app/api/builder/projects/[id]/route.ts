import { route, json } from "@/server/security/api";
import { apiActor } from "@/app/api/admin/_lib/guard";
import { getBuilderProject } from "@/server/services/builder-portal";

export const GET = route(async (req, { params }) => json(await getBuilderProject(await apiActor(req), (await params).id!)));
