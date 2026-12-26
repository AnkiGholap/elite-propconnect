import { getStorage, isPublicKey } from "@/server/storage";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", svg: "image/svg+xml", pdf: "application/pdf" };

export async function GET(req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const { key: parts } = await params;
  const key = parts.map(decodeURIComponent).join("/");
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  if (!isPublicKey(key) || key.includes("..") || key.includes("\\") || !TYPES[ext]) return new Response("Not found", { status: 404 });
  const demo = /^public\/demo\/([a-z0-9-]+\.svg)$/.exec(key);
  if (demo) return Response.redirect(new URL(`/demo-media/${demo[1]}`, req.url), 307);
  const file = await getStorage()
    .get(key)
    .catch(() => null);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "content-type": TYPES[ext],
      "content-length": String(file.bytes.length),
      "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
