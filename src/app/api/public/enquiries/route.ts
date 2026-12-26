import { json, route } from "@/server/security/api";
import { clientIp } from "@/server/security/rate-limit";
import { enquirySchema } from "@/features/public/enquiry-schema";
import { submitEnquiry } from "@/server/services/enquiries";
import { readJsonBody } from "../_body";

export const dynamic = "force-dynamic";

export const POST = route(async (req, { requestId }) => {
  const input = enquirySchema.parse(await readJsonBody(req));
  const result = await submitEnquiry(input, { ip: clientIp(req.headers), requestId });
  return json(result, { status: 201, headers: { "cache-control": "no-store" } });
});
