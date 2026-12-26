import { route, notFound } from "@/server/security/api";
import { authorize } from "@/server/permissions";
import { getStorage } from "@/server/storage";
import { apiActor } from "../../admin/_lib/guard";
import { CONTENT_TYPES, KEY_PATTERN, PRIVATE_READ } from "../_purposes";

const handler = route(async (req, { params }) => {
  const { key: parts } = (await params) as unknown as { key: string[] };
  const key = (parts ?? []).join("/");
  const m = KEY_PATTERN.exec(key);
  if (!m) throw notFound("File");
  const [, bucket, prefix, ext] = m;

  let cache = "public, max-age=31536000, immutable";
  if (bucket === "private") {
    const actor = await apiActor(req);
    const permission = PRIVATE_READ[prefix!];
    if (!permission) throw notFound("File");
    authorize(actor, permission);
    cache = "private, no-store";
  }
  const file = await getStorage().get(key);
  if (!file) throw notFound("File");
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "content-type": CONTENT_TYPES[ext!]!,
      "content-length": String(file.bytes.length),
      "content-disposition": ext === "pdf" ? "attachment" : "inline",
      "cache-control": cache,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
});

export const GET = (req: Request, ctx: { params: Promise<{ key: string[] }> }) => handler(req, ctx as unknown as { params: Promise<Record<string, string>> });
