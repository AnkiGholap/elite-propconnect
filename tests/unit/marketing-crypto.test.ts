import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { CryptoConfigError, CryptoIntegrityError, decryptSecret, encryptSecret, keyRingFromEnv, needsRotation, parseEnvelope } from "@/server/integrations/crypto";

const key = () => randomBytes(32).toString("base64");
const ringOf = (env: Record<string, string>) => keyRingFromEnv(env as unknown as NodeJS.ProcessEnv)!;

describe("token encryption (AES-256-GCM, versioned envelope)", () => {
  it("round-trips and never stores plaintext", () => {
    const ring = ringOf({ ENCRYPTION_KEY: key() });
    const env = encryptSecret("EAAB-secret-token", "social_connection:INSTAGRAM:1", ring);
    expect(env.startsWith("epc1.1.")).toBe(true);
    expect(env).not.toContain("EAAB-secret-token");
    expect(decryptSecret(env, "social_connection:INSTAGRAM:1", ring)).toBe("EAAB-secret-token");
  });

  it("uses a fresh IV per encryption", () => {
    const ring = ringOf({ ENCRYPTION_KEY: key() });
    expect(encryptSecret("same", "a", ring)).not.toBe(encryptSecret("same", "a", ring));
  });

  it("rejects tampered ciphertext, tag and associated data", () => {
    const ring = ringOf({ ENCRYPTION_KEY: key() });
    const env = encryptSecret("token", "row-1", ring);
    const p = env.split(".");
    const flip = (s: string) => (s[0] === "A" ? "B" : "A") + s.slice(1);
    expect(() => decryptSecret([p[0], p[1], p[2], p[3], flip(p[4]!)].join("."), "row-1", ring)).toThrow(CryptoIntegrityError);
    expect(() => decryptSecret([p[0], p[1], p[2], flip(p[3]!), p[4]].join("."), "row-1", ring)).toThrow(CryptoIntegrityError);
    expect(() => decryptSecret(env, "row-2", ring)).toThrow(CryptoIntegrityError);
    expect(() => decryptSecret("not-an-envelope", "row-1", ring)).toThrow(CryptoIntegrityError);
  });

  it("rejects a different key", () => {
    const env = encryptSecret("token", "r", ringOf({ ENCRYPTION_KEY: key() }));
    expect(() => decryptSecret(env, "r", ringOf({ ENCRYPTION_KEY: key() }))).toThrow(CryptoIntegrityError);
  });

  it("supports rotation: old envelopes stay readable and are flagged for re-encryption", () => {
    const oldKey = key();
    const oldRing = ringOf({ ENCRYPTION_KEY: oldKey, ENCRYPTION_KEY_VERSION: "1" });
    const sealedWithOld = encryptSecret("token", "r", oldRing);
    const newRing = ringOf({ ENCRYPTION_KEY: key(), ENCRYPTION_KEY_VERSION: "2", ENCRYPTION_KEY_PREVIOUS: `1:${oldKey}` });
    expect(decryptSecret(sealedWithOld, "r", newRing)).toBe("token");
    expect(needsRotation(sealedWithOld, newRing)).toBe(true);
    const resealed = encryptSecret("token", "r", newRing);
    expect(parseEnvelope(resealed).keyVersion).toBe("2");
    expect(needsRotation(resealed, newRing)).toBe(false);
  });

  it("fails clearly when the key is missing, short, or its version is unknown", () => {
    expect(keyRingFromEnv({} as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(() => encryptSecret("x", "a", null)).toThrow(CryptoConfigError);
    expect(() => keyRingFromEnv({ ENCRYPTION_KEY: Buffer.from("short").toString("base64") } as unknown as NodeJS.ProcessEnv)).toThrow(CryptoConfigError);
    const env = encryptSecret("x", "a", ringOf({ ENCRYPTION_KEY: key(), ENCRYPTION_KEY_VERSION: "9" }));
    expect(() => decryptSecret(env, "a", ringOf({ ENCRYPTION_KEY: key(), ENCRYPTION_KEY_VERSION: "1" }))).toThrow(CryptoConfigError);
  });
});
