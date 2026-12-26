import "server-only";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { cloudinaryFromEnv } from "./cloudinary";

export type StoredFile = { key: string; mimeType: string; sizeBytes: number };

export interface StorageAdapter {
  put(input: { bytes: Buffer; mimeType: string; prefix: string; ext: string; isPublic: boolean }): Promise<StoredFile>;
  get(key: string): Promise<{ bytes: Buffer } | null>;
  delete(key: string): Promise<void>;
}

const MAGIC: { mime: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { mime: "image/jpeg", ext: "jpg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/png", ext: "png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/webp", ext: "webp", test: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" },
  { mime: "application/pdf", ext: "pdf", test: (b) => b.subarray(0, 5).toString() === "%PDF-" },
];

export class UploadError extends Error {
  readonly status = 422;
}

/** Validates declared MIME against file signature and size; returns the canonical mime/ext. */
export function validateUpload(bytes: Buffer, declaredMime: string, opts: { maxBytes: number; allow: string[] }) {
  if (bytes.length === 0) throw new UploadError("Empty file");
  if (bytes.length > opts.maxBytes) throw new UploadError(`File exceeds ${Math.round(opts.maxBytes / 1024 / 1024)} MB`);
  const hit = MAGIC.find((m) => m.test(bytes));
  if (!hit || !opts.allow.includes(hit.mime)) throw new UploadError("Unsupported file type");
  if (hit.mime !== declaredMime) throw new UploadError("File content does not match its declared type");
  return { mime: hit.mime, ext: hit.ext };
}

class LocalStorage implements StorageAdapter {
  private root = path.resolve(process.env.STORAGE_LOCAL_DIR ?? "./uploads-dev");

  private resolve(key: string) {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error("Invalid storage key");
    return full;
  }
  async put({ bytes, mimeType, prefix, ext, isPublic }: Parameters<StorageAdapter["put"]>[0]) {
    const key = `${isPublic ? "public" : "private"}/${prefix}/${randomUUID()}.${ext}`;
    const full = this.resolve(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, bytes);
    return { key, mimeType, sizeBytes: bytes.length };
  }
  async get(key: string) {
    try {
      return { bytes: await readFile(this.resolve(key)) };
    } catch {
      return null;
    }
  }
  async delete(key: string) {
    await unlink(this.resolve(key)).catch(() => undefined);
  }
}

let instance: StorageAdapter | null = null;

export function getStorage(): StorageAdapter {
  if (instance) return instance;
  const driver = process.env.STORAGE_DRIVER ?? "local";
  if (driver === "local") {
    if (process.env.APP_ENV === "production") throw new Error("Local storage is not allowed in production; set STORAGE_DRIVER=cloudinary");
    return (instance = new LocalStorage());
  }
  if (driver === "cloudinary") {
    return (instance = cloudinaryFromEnv());
  }
  throw new Error(`Storage driver "${driver}" is not configured`);
}

export const isPublicKey = (key: string) => key.startsWith("public/");
