import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "@/app/api/admin/_lib/guard";
import { getJobStats, retryJob, runTickAsStaff } from "@/server/services/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bodySchema = z.discriminatedUnion("action", [z.object({ action: z.literal("run") }), z.object({ action: z.literal("retry"), id: z.string().min(1).max(40) })]);

export const GET = route(async (req) => json(await getJobStats(await apiActor(req))));

export const POST = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  const body = await readJson(req, bodySchema, 2_000);
  const ctx = ctxOf(req, requestId);
  return json(body.action === "run" ? await runTickAsStaff(actor, ctx) : await retryJob(actor, body.id, ctx));
});
