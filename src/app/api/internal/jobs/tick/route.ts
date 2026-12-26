import { route, json, HttpError } from "@/server/security/api";
import { jobSecretConfigured, jobSecretValid } from "@/server/jobs/auth";
import { runTick } from "@/server/services/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const secrets = () => [process.env.JOB_SECRET, process.env.CRON_SECRET];

const handle = route(async (req) => {
  if (!jobSecretConfigured(secrets())) throw new HttpError(503, "not_configured", "Job runner is not configured");
  if (!jobSecretValid(req.headers.get("authorization"), secrets())) {
    throw new HttpError(401, "unauthorized", "Invalid credentials");
  }
  const result = await runTick({ budgetMs: 45_000 });
  return json({ ok: true, ...result }, { headers: { "cache-control": "no-store" } });
});

export const GET = handle;
export const POST = handle;
