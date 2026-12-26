import { describe, expect, it, vi } from "vitest";
import { CloudinaryStorage, signParams } from "@/server/storage/cloudinary";

const cfg = { cloudName: "demo", apiKey: "key123", apiSecret: "abcd" };

describe("signParams", () => {
  it("matches the documented Cloudinary signature example", () => {
    const sig = signParams({ eager: "w_400,h_300,c_pad|w_260,h_200,c_crop", public_id: "sample_image", timestamp: 1315060510 }, "abcd");
    expect(sig).toBe("bfd09f95f331f558cbd1320e67aa8d488770583e");
  });
  it("ignores empty values and sorts keys", () => {
    expect(signParams({ b: 2, a: 1, c: "" }, "s")).toBe(signParams({ a: 1, b: 2 }, "s"));
  });
});

describe("CloudinaryStorage", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

  it("uploads public images as image/upload and returns a public key", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const s = new CloudinaryStorage({ ...cfg, fetchImpl: fetchImpl as unknown as typeof fetch });
    const out = await s.put({ bytes: png, mimeType: "image/png", prefix: "project-media", ext: "png", isPublic: true });
    expect(out.key).toMatch(/^public\/project-media\/[0-9a-f-]{36}\.png$/);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.cloudinary.com/v1_1/demo/image/upload");
    const form = init.body as FormData;
    expect(form.get("type")).toBe("upload");
    expect(form.get("api_key")).toBe("key123");
    expect(String(form.get("public_id"))).not.toContain(".png");
    expect(form.get("signature")).toMatch(/^[0-9a-f]{40}$/);
    expect(form.has("api_secret")).toBe(false);
  });

  it("stores private PDFs as authenticated raw assets", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const s = new CloudinaryStorage({ ...cfg, fetchImpl: fetchImpl as unknown as typeof fetch });
    const out = await s.put({ bytes: Buffer.from("%PDF-1"), mimeType: "application/pdf", prefix: "kyc/p1", ext: "pdf", isPublic: false });
    expect(out.key.startsWith("private/kyc/p1/")).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.cloudinary.com/v1_1/demo/raw/upload");
    const form = init.body as FormData;
    expect(form.get("type")).toBe("authenticated");
    expect(String(form.get("public_id"))).toMatch(/\.pdf$/);
  });

  it("never builds a public CDN URL for private keys", async () => {
    const fetchImpl = vi.fn(async () => new Response(png, { status: 200 }));
    const s = new CloudinaryStorage({ ...cfg, fetchImpl: fetchImpl as unknown as typeof fetch });
    await s.get("private/kyc/p1/0b5a6a1e-0000-4000-8000-000000000001.png");
    const url = String((fetchImpl.mock.calls[0] as unknown as [string])[0]);
    expect(url).toContain("api.cloudinary.com/v1_1/demo/image/download");
    expect(url).toContain("type=authenticated");
    expect(url).toContain("signature=");
    expect(url).not.toContain("res.cloudinary.com");
  });

  it("reads public keys from the CDN and maps 404 to null", async () => {
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 404 }));
    const s = new CloudinaryStorage({ ...cfg, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(await s.get("public/project-media/0b5a6a1e-0000-4000-8000-000000000001.jpg")).toBeNull();
    expect(String((fetchImpl.mock.calls[0] as unknown as [string])[0])).toBe("https://res.cloudinary.com/demo/image/upload/project-media/0b5a6a1e-0000-4000-8000-000000000001.jpg");
  });

  it("rejects traversal and malformed keys", async () => {
    const s = new CloudinaryStorage({ ...cfg, fetchImpl: vi.fn() as unknown as typeof fetch });
    await expect(s.get("public/../etc/passwd.png")).rejects.toThrow();
    await expect(s.get("other/x.png")).rejects.toThrow();
  });

  it("surfaces upload failures and does not leak the secret in errors", async () => {
    const fetchImpl = vi.fn(async () => new Response("bad", { status: 401 }));
    const s = new CloudinaryStorage({ ...cfg, fetchImpl: fetchImpl as unknown as typeof fetch });
    const err = await s.put({ bytes: png, mimeType: "image/png", prefix: "x", ext: "png", isPublic: true }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).not.toContain("abcd");
  });

  it("deletes with a signed destroy call", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const s = new CloudinaryStorage({ ...cfg, fetchImpl: fetchImpl as unknown as typeof fetch });
    await s.delete("public/project-media/0b5a6a1e-0000-4000-8000-000000000001.png");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.cloudinary.com/v1_1/demo/image/destroy");
    expect(String(init.body)).toContain("invalidate=true");
  });
});
