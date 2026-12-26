const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Returns digits-only E.164 without "+" (India default), or null when the number is not plausible. */
export function normalisePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const hadPlus = raw.trim().startsWith("+");
  let digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  if (!hadPlus && digits.startsWith("00")) digits = digits.slice(2);
  else if (!hadPlus && digits.length === 11 && digits.startsWith("0")) digits = `91${digits.slice(1)}`;
  else if (!hadPlus && digits.length === 10) digits = `91${digits}`;
  if (digits.startsWith("91") && digits.length === 12) return /^91[6-9]\d{9}$/.test(digits) ? digits : null;
  if (digits.startsWith("91") && !hadPlus) return null;
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

export function normaliseEmail(raw: string | null | undefined): string | null {
  const v = raw?.trim().toLowerCase();
  return v && v.length <= 254 && EMAIL_RE.test(v) ? v : null;
}

/** Every identity key a contact can be matched by (phone first). Used to lock and look up duplicates. */
export function contactKeys(input: { phone?: string | null; email?: string | null }): string[] {
  return [normalisePhone(input.phone), normaliseEmail(input.email)].filter((k): k is string => !!k);
}

/** Primary dedupe key: normalised phone digits, else lower-cased email, else null. */
export function normaliseContactKey(input: { phone?: string | null; email?: string | null }): string | null {
  return contactKeys(input)[0] ?? null;
}
