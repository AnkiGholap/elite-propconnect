import { route, json } from "@/server/security/api";
import { apiActor } from "../../../admin/_lib/guard";
import { listWhatsappTemplates } from "@/server/services/marketing-whatsapp";

export const GET = route(async (req) => json({ templates: await listWhatsappTemplates(await apiActor(req)) }));
