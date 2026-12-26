const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

/** Digits-only phone. Bare 10-digit and 0-prefixed 11-digit numbers default to +91. Returns null when not a plausible number. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/[^\d]/g, "");
  if (!digits) return null;
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (!raw.trim().startsWith("+")) {
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    if (digits.length === 10) digits = `91${digits}`;
  }
  if (digits.startsWith("91") && digits.length === 12 && !/^[6-9]/.test(digits.slice(2))) return null;
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

export function normalizeEmail(raw: string | null | undefined): string | null {
  const v = raw?.trim().toLowerCase();
  return v && EMAIL.test(v) ? v : null;
}

/** Phone wins over email so one person using both stays one lead. */
export function contactKeyOf(input: { phone?: string | null; email?: string | null }): string | null {
  return normalizePhone(input.phone) ?? normalizeEmail(input.email);
}

/** Every key a contact could already be stored under; used for dedupe lookups. */
export function contactKeysOf(input: { phone?: string | null; email?: string | null }): string[] {
  return [normalizePhone(input.phone), normalizeEmail(input.email)].filter((k): k is string => k !== null);
}
