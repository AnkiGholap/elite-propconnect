import { route, json } from "@/server/security/api";
import { apiActor } from "../../admin/_lib/guard";
import { listPublishedProjects } from "@/server/services/marketing-content";

export const GET = route(async (req) => json({ projects: await listPublishedProjects(await apiActor(req)) }));
