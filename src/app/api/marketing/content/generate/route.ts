import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, readJson } from "../../../admin/_lib/guard";
import { generateProjectContent } from "@/server/services/marketing-content";

export const POST = route(async (req) => json(await generateProjectContent(await apiActor(req), await readJson(req, z.unknown()))));
