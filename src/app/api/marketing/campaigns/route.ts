import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../admin/_lib/guard";
import { createCampaign, listCampaigns } from "@/server/services/marketing-campaigns";

export const GET = route(async (req) => json({ campaigns: await listCampaigns(await apiActor(req)) }));
export const POST = route(async (req, { requestId }) => json(await createCampaign(await apiActor(req), await readJson(req, z.unknown()), ctxOf(req, requestId)), { status: 201 }));
