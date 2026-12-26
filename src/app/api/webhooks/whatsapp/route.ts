import { NextResponse } from "next/server";
import { answerChallenge } from "@/server/integrations/meta/webhook";
import { handleWhatsAppWebhook } from "@/server/services/marketing-webhooks";

export const dynamic = "force-dynamic";
const MAX_BODY = 1_000_000;

export async function GET(req: Request) {
  const token = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN ?? process.env.META_WEBHOOK_VERIFY_TOKEN;
  const challenge = answerChallenge(new URL(req.url).searchParams, token);
  if (challenge === null) return new NextResponse("Forbidden", { status: 403 });
  return new NextResponse(challenge, { status: 200, headers: { "content-type": "text/plain" } });
}

export async function POST(req: Request) {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  try {
    const res = await handleWhatsAppWebhook(raw, req.headers.get("x-hub-signature-256"));
    return NextResponse.json(res.body, { status: res.status });
  } catch {
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
