import { json, route } from "@/server/security/api";
import { clientIp } from "@/server/security/rate-limit";
import { siteVisitSchema } from "@/features/public/enquiry-schema";
import { submitSiteVisitRequest } from "@/server/services/enquiries";
import { readJsonBody } from "../_body";

export const dynamic = "force-dynamic";

export const POST = route(async (req, { requestId }) => {
  const input = siteVisitSchema.parse(await readJsonBody(req));
  const result = await submitSiteVisitRequest(input, { ip: clientIp(req.headers), requestId });
  return json(result, { status: 201, headers: { "cache-control": "no-store" } });
});
