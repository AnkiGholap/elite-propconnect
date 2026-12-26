import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../admin/_lib/guard";
import { createCreative } from "@/server/services/marketing-content";

export const POST = route(async (req, { requestId }) => json(await createCreative(await apiActor(req), await readJson(req, z.unknown()), ctxOf(req, requestId)), { status: 201 }));
