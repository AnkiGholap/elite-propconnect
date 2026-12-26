import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { StorageAdapter, StoredFile } from "./index";

type Config = { cloudName: string; apiKey: string; apiSecret: string; fetchImpl?: typeof fetch };

const API = "https://api.cloudinary.com/v1_1";
const CDN = "https://res.cloudinary.com";
const TIMEOUT_MS = 20_000;

/** Cloudinary request signature: sha1 of the sorted "k=v" pairs joined with "&", followed by the secret. */
export function signParams(params: Record<string, string | number | undefined>, secret: string): string {
  const payload = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== "")
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  return createHash("sha1").update(payload + secret).digest("hex");
}

const isRaw = (ext: string) => ext !== "jpg" && ext !== "jpeg" && ext !== "png" && ext !== "webp";

/**
 * Key layout: "<public|private>/<prefix>/<uuid>.<ext>". Images are stored as Cloudinary "image" assets
 * (public id without extension); PDFs are stored as "raw" assets (public id includes the extension).
 * Private keys use delivery type "authenticated", so they have no public URL and are only reachable
 * through a short-lived signed download request made by this server.
 */
function parseKey(key: string) {
  if (key.includes("..") || key.includes("\\")) throw new Error("Invalid storage key");
  const m = /^(public|private)\/(.+)\/([A-Za-z0-9-]+)\.([a-z0-9]+)$/.exec(key);
  if (!m) throw new Error("Invalid storage key");
  const [, bucket, prefix, id, ext] = m as unknown as [string, "public" | "private", string, string, string];
  const raw = isRaw(ext);
  return {
    type: bucket === "public" ? "upload" : "authenticated",
    resourceType: raw ? "raw" : "image",
    ext,
    publicId: raw ? `${prefix}/${id}.${ext}` : `${prefix}/${id}`,
  };
}

export class CloudinaryStorage implements StorageAdapter {
  private fetchImpl: typeof fetch;
  constructor(private cfg: Config) {
    this.fetchImpl = cfg.fetchImpl ?? fetch;
  }

  private async call(url: string, init: RequestInit) {
    const res = await this.fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    return res;
  }

  async put({ bytes, mimeType, prefix, ext, isPublic }: Parameters<StorageAdapter["put"]>[0]): Promise<StoredFile> {
    const id = randomUUID();
    const key = `${isPublic ? "public" : "private"}/${prefix}/${id}.${ext}`;
    const meta = parseKey(key);
    const timestamp = Math.floor(Date.now() / 1000);
    const signed = { public_id: meta.publicId, type: meta.type, timestamp, overwrite: "false" };
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(bytes)], { type: mimeType }), `${id}.${ext}`);
    form.set("api_key", this.cfg.apiKey);
    for (const [k, v] of Object.entries(signed)) form.set(k, String(v));
    form.set("signature", signParams(signed, this.cfg.apiSecret));
    const res = await this.call(`${API}/${this.cfg.cloudName}/${meta.resourceType}/upload`, { method: "POST", body: form });
    if (!res.ok) throw new Error(`Image storage upload failed (${res.status})`);
    return { key, mimeType, sizeBytes: bytes.length };
  }

  async get(key: string) {
    const meta = parseKey(key);
    if (meta.type === "upload") {
      const path = meta.resourceType === "raw" ? meta.publicId : `${meta.publicId}.${meta.ext}`;
      const res = await this.call(`${CDN}/${this.cfg.cloudName}/${meta.resourceType}/upload/${path}`, { method: "GET" });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Image storage fetch failed (${res.status})`);
      return { bytes: Buffer.from(await res.arrayBuffer()) };
    }
    const timestamp = Math.floor(Date.now() / 1000);
    const params = {
      public_id: meta.publicId,
      type: meta.type,
      timestamp,
      ...(meta.resourceType === "image" ? { format: meta.ext } : {}),
    };
    const q = new URLSearchParams({
      ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
      api_key: this.cfg.apiKey,
      signature: signParams(params, this.cfg.apiSecret),
    });
    const res = await this.call(`${API}/${this.cfg.cloudName}/${meta.resourceType}/download?${q}`, { method: "GET" });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Image storage download failed (${res.status})`);
    return { bytes: Buffer.from(await res.arrayBuffer()) };
  }

  async delete(key: string) {
    const meta = parseKey(key);
    const timestamp = Math.floor(Date.now() / 1000);
    const signed = { public_id: meta.publicId, type: meta.type, timestamp, invalidate: "true" };
    const body = new URLSearchParams({
      ...Object.fromEntries(Object.entries(signed).map(([k, v]) => [k, String(v)])),
      api_key: this.cfg.apiKey,
      signature: signParams(signed, this.cfg.apiSecret),
    });
    const res = await this.call(`${API}/${this.cfg.cloudName}/${meta.resourceType}/destroy`, { method: "POST", body });
    if (!res.ok && res.status !== 404) throw new Error(`Image storage delete failed (${res.status})`);
  }
}

export function cloudinaryFromEnv(): CloudinaryStorage {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) throw new Error("Cloudinary storage is not configured (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET)");
  return new CloudinaryStorage({ cloudName, apiKey, apiSecret });
}
