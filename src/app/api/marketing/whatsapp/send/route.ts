import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../admin/_lib/guard";
import { sendTemplateToLead } from "@/server/services/marketing-whatsapp";

export const POST = route(async (req, { requestId }) => json(await sendTemplateToLead(await apiActor(req), await readJson(req, z.unknown()), ctxOf(req, requestId))));
