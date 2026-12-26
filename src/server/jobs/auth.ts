import { createHash, timingSafeEqual } from "node:crypto";

const digest = (v: string) => createHash("sha256").update(v).digest();

/** Constant-time check of an `Authorization: Bearer` header against the configured job secrets. */
export function jobSecretValid(header: string | null, secrets: (string | undefined)[]): boolean {
  const configured = secrets.filter((s): s is string => !!s && s.length >= 16);
  if (configured.length === 0) return false;
  const m = /^Bearer (.+)$/.exec(header ?? "");
  const given = digest(m?.[1] ?? "");
  let ok = false;
  for (const s of configured) ok = timingSafeEqual(given, digest(s)) || ok;
  return !!m && ok;
}

export const jobSecretConfigured = (secrets: (string | undefined)[]) => secrets.some((s) => !!s && s.length >= 16);
