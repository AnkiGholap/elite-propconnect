import { json, notFound, route } from "@/server/security/api";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import { getConfirmation } from "@/server/services/enquiries";

export const dynamic = "force-dynamic";

export const GET = route(async (req, { params }) => {
  await rateLimit(`pub:confirm:ip:${clientIp(req.headers)}`, 60, 600);
  const { token } = await params;
  const confirmation = await getConfirmation(token ?? "");
  if (!confirmation) throw notFound("Confirmation");
  return json(confirmation, { headers: { "cache-control": "no-store" } });
});
