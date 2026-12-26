import { NextResponse } from "next/server";
import { route, HttpError } from "@/server/security/api";
import { apiActor, ctxOf } from "../../../../admin/_lib/guard";
import { completeMetaOAuth } from "@/server/services/marketing-connections";
import { siteUrl } from "@/features/public/site";

const back = (q: string) => NextResponse.redirect(`${siteUrl()}/admin/marketing/connections?${q}`, 303);

export const GET = route(async (req, { requestId }) => {
  const actor = await apiActor(req);
  const url = new URL(req.url);
  if (url.searchParams.get("error")) return back(`error=${encodeURIComponent(url.searchParams.get("error_description") ?? "Authorisation was cancelled.")}`);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return back("error=Authorisation+response+was+incomplete.");
  try {
    await completeMetaOAuth(actor, { code, state }, ctxOf(req, requestId));
  } catch (e) {
    if (e instanceof HttpError) return back(`error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  return back("connected=meta");
});
