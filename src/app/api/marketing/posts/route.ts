import { z } from "zod";
import { route, json, HttpError } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../admin/_lib/guard";
import { createPost, listCalendar } from "@/server/services/marketing-posts";

const range = z.object({ from: z.string().datetime(), to: z.string().datetime() });

export const GET = route(async (req) => {
  const actor = await apiActor(req);
  const sp = new URL(req.url).searchParams;
  const parsed = range.safeParse({ from: sp.get("from"), to: sp.get("to") });
  if (!parsed.success) throw new HttpError(422, "validation_error", "Invalid input", { from: "from and to must be ISO timestamps" });
  const from = new Date(parsed.data.from);
  const to = new Date(parsed.data.to);
  if (to <= from || to.getTime() - from.getTime() > 62 * 86_400_000) throw new HttpError(422, "validation_error", "Invalid input", { to: "The range must be between 1 and 62 days" });
  return json(await listCalendar(actor, { from, to }));
});

export const POST = route(async (req, { requestId }) => json(await createPost(await apiActor(req), await readJson(req, z.unknown()), ctxOf(req, requestId)), { status: 201 }));
