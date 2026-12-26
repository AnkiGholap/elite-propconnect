import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ENVELOPE_PREFIX = "epc1";
const IV_BYTES = 12;
const KEY_BYTES = 32;

export type KeyRing = { current: string; keys: Record<string, Buffer> };

export class CryptoConfigError extends Error {}
export class CryptoIntegrityError extends Error {}

function decodeKey(raw: string, label: string): Buffer {
  const key = Buffer.from(raw.trim(), "base64");
  if (key.length !== KEY_BYTES) throw new CryptoConfigError(`${label} must be ${KEY_BYTES} bytes, base64-encoded`);
  return key;
}

/**
 * ENCRYPTION_KEY is the active key (version ENCRYPTION_KEY_VERSION, default "1").
 * ENCRYPTION_KEY_PREVIOUS lists retired keys as "version:base64,version:base64" so old envelopes stay readable during rotation.
 */
export function keyRingFromEnv(env: NodeJS.ProcessEnv = process.env): KeyRing | null {
  const active = env.ENCRYPTION_KEY;
  if (!active) return null;
  const version = (env.ENCRYPTION_KEY_VERSION ?? "1").trim();
  if (!/^[A-Za-z0-9_-]{1,16}$/.test(version)) throw new CryptoConfigError("ENCRYPTION_KEY_VERSION is invalid");
  const keys: Record<string, Buffer> = {};
  for (const part of (env.ENCRYPTION_KEY_PREVIOUS ?? "").split(",").map((p) => p.trim()).filter(Boolean)) {
    const idx = part.indexOf(":");
    if (idx < 1) throw new CryptoConfigError("ENCRYPTION_KEY_PREVIOUS entries must be version:base64");
    keys[part.slice(0, idx)] = decodeKey(part.slice(idx + 1), "Previous encryption key");
  }
  keys[version] = decodeKey(active, "ENCRYPTION_KEY");
  return { current: version, keys };
}

export const encryptionConfigured = () => {
  try {
    return keyRingFromEnv() !== null;
  } catch {
    return false;
  }
};

function requireRing(ring: KeyRing | null | undefined): KeyRing {
  const r = ring ?? keyRingFromEnv();
  if (!r) throw new CryptoConfigError("ENCRYPTION_KEY is not configured");
  return r;
}

/** AES-256-GCM. Envelope: epc1.<keyVersion>.<iv>.<tag>.<ciphertext> (base64url). `aad` binds the ciphertext to its owner so it cannot be swapped between rows. */
export function encryptSecret(plaintext: string, aad: string, ring?: KeyRing | null): string {
  const r = requireRing(ring);
  const key = r.keys[r.current]!;
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [ENVELOPE_PREFIX, r.current, iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

export function parseEnvelope(envelope: string) {
  const parts = envelope.split(".");
  if (parts.length !== 5 || parts[0] !== ENVELOPE_PREFIX) throw new CryptoIntegrityError("Unrecognised secret envelope");
  return { keyVersion: parts[1]!, iv: Buffer.from(parts[2]!, "base64url"), tag: Buffer.from(parts[3]!, "base64url"), ct: Buffer.from(parts[4]!, "base64url") };
}

export function decryptSecret(envelope: string, aad: string, ring?: KeyRing | null): string {
  const r = requireRing(ring);
  const { keyVersion, iv, tag, ct } = parseEnvelope(envelope);
  const key = r.keys[keyVersion];
  if (!key) throw new CryptoConfigError(`No key available for version ${keyVersion}`);
  if (iv.length !== IV_BYTES || tag.length !== 16) throw new CryptoIntegrityError("Malformed secret envelope");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  } catch {
    throw new CryptoIntegrityError("Secret failed integrity verification");
  }
}

/** True when the envelope was sealed with a retired key and should be re-encrypted. */
export function needsRotation(envelope: string, ring?: KeyRing | null): boolean {
  return parseEnvelope(envelope).keyVersion !== requireRing(ring).current;
}
