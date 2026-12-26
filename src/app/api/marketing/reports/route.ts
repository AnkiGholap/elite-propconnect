import { z } from "zod";
import { route, json, HttpError } from "@/server/security/api";
import { apiActor } from "../../admin/_lib/guard";
import { marketingReport } from "@/server/services/marketing-campaigns";

const range = z.object({ from: z.string().datetime(), to: z.string().datetime() });

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  const sp = new URL(req.url).searchParams;
  const p = range.safeParse({ from: sp.get("from"), to: sp.get("to") });
  if (!p.success) throw new HttpError(422, "validation_error", "Invalid input", { from: "from and to must be ISO timestamps" });
  return json(await marketingReport(actor, { from: new Date(p.data.from), to: new Date(p.data.to) }));
});
