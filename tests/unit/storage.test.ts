import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UploadError, getStorage, isPublicKey, validateUpload } from "@/server/storage";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);
const PDF = Buffer.from("%PDF-1.7\n" + "x".repeat(32));
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(16)]);
const opts = { maxBytes: 1024 * 1024, allow: ["image/png", "image/jpeg", "image/webp", "application/pdf"] };

describe("validateUpload", () => {
  it("accepts matching signatures and returns canonical type", () => {
    expect(validateUpload(PNG, "image/png", opts)).toEqual({ mime: "image/png", ext: "png" });
    expect(validateUpload(JPEG, "image/jpeg", opts)).toEqual({ mime: "image/jpeg", ext: "jpg" });
    expect(validateUpload(WEBP, "image/webp", opts)).toEqual({ mime: "image/webp", ext: "webp" });
    expect(validateUpload(PDF, "application/pdf", opts)).toEqual({ mime: "application/pdf", ext: "pdf" });
  });

  it("rejects content that does not match the declared type (magic byte mismatch)", () => {
    expect(() => validateUpload(PNG, "image/jpeg", opts)).toThrow("does not match");
    expect(() => validateUpload(PDF, "image/png", opts)).toThrow(UploadError);
  });

  it("rejects executables and scripts disguised as images", () => {
    expect(() => validateUpload(Buffer.from("MZ\x90\x00 pretend exe"), "image/png", opts)).toThrow("Unsupported file type");
    expect(() => validateUpload(Buffer.from("<script>alert(1)</script>"), "image/png", opts)).toThrow("Unsupported file type");
    expect(() => validateUpload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), "image/svg+xml", opts)).toThrow("Unsupported file type");
  });

  it("rejects types outside the allow list even when the signature is valid", () => {
    expect(() => validateUpload(PDF, "application/pdf", { ...opts, allow: ["image/png"] })).toThrow("Unsupported file type");
  });

  it("rejects oversize and empty files", () => {
    expect(() => validateUpload(Buffer.concat([PNG, Buffer.alloc(2048)]), "image/png", { ...opts, maxBytes: 1024 })).toThrow("exceeds");
    expect(() => validateUpload(Buffer.alloc(0), "image/png", opts)).toThrow("Empty file");
  });

  it("accepts a file exactly at the size limit", () => {
    expect(() => validateUpload(PNG, "image/png", { ...opts, maxBytes: PNG.length })).not.toThrow();
  });

  it("reports a 422 status on failure", () => {
    expect(() => validateUpload(Buffer.alloc(0), "image/png", opts)).toThrow(expect.objectContaining({ status: 422 }));
  });
});

describe("local storage key handling", () => {
  let base: string;
  let root: string;

  beforeAll(async () => {
    base = await mkdtemp(path.join(os.tmpdir(), "epc-storage-test-"));
    root = path.join(base, "uploads");
    await mkdir(root, { recursive: true });
    await mkdir(path.join(base, "uploads-evil"), { recursive: true });
    await writeFile(path.join(base, "secret.txt"), "secret");
    await writeFile(path.join(base, "uploads-evil", "f.txt"), "sibling");
    process.env.STORAGE_LOCAL_DIR = root;
    process.env.STORAGE_DRIVER = "local";
  });

  afterAll(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it("stores under a generated key and reads it back", async () => {
    const s = getStorage();
    const stored = await s.put({ bytes: PNG, mimeType: "image/png", prefix: "projects", ext: "png", isPublic: true });
    expect(stored.key).toMatch(/^public\/projects\/[0-9a-f-]{36}\.png$/);
    expect((await s.get(stored.key))?.bytes.equals(PNG)).toBe(true);
    await s.delete(stored.key);
    expect(await s.get(stored.key)).toBeNull();
  });

  it("refuses path traversal keys", async () => {
    const s = getStorage();
    expect(await s.get("../secret.txt")).toBeNull();
    expect(await s.get("public/../../secret.txt")).toBeNull();
    expect(await s.get("..\\secret.txt")).toBeNull();
    expect(await s.get(path.join(base, "secret.txt"))).toBeNull();
  });

  it("refuses sibling directories that share the root prefix", async () => {
    expect(await getStorage().get("../uploads-evil/f.txt")).toBeNull();
  });

  it("does not delete files outside the root", async () => {
    await expect(getStorage().delete("../secret.txt")).rejects.toThrow("Invalid storage key");
    expect(await readFile(path.join(base, "secret.txt"), "utf8")).toBe("secret");
  });

  it("rejects writes whose prefix escapes the root", async () => {
    await expect(
      getStorage().put({ bytes: PNG, mimeType: "image/png", prefix: "../../escape", ext: "png", isPublic: false }),
    ).rejects.toThrow("Invalid storage key");
  });

  it("classifies public keys by prefix only", () => {
    expect(isPublicKey("public/a.png")).toBe(true);
    expect(isPublicKey("private/a.png")).toBe(false);
    expect(isPublicKey("x/public/a.png")).toBe(false);
  });
});
