import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../admin/_lib/guard";
import { getCampaign, updateCampaign } from "@/server/services/marketing-campaigns";

export const GET = route(async (req, { params }) => json(await getCampaign(await apiActor(req), (await params).id!)));
export const PATCH = route(async (req, { params, requestId }) => json(await updateCampaign(await apiActor(req), (await params).id!, await readJson(req, z.unknown()), ctxOf(req, requestId))));
