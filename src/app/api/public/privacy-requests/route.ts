import { json, route } from "@/server/security/api";
import { clientIp } from "@/server/security/rate-limit";
import { publicRequestSchema } from "@/features/privacy/schema";
import { submitPrivacyRequest } from "@/server/services/privacy";
import { readJsonBody } from "../_body";

export const dynamic = "force-dynamic";

export const POST = route(async (req, { requestId }) => {
  const input = publicRequestSchema.parse(await readJsonBody(req));
  const result = await submitPrivacyRequest(input, { ip: clientIp(req.headers), requestId });
  return json(result, { status: 202, headers: { "cache-control": "no-store" } });
});
