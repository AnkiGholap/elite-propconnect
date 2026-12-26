/** Returns a same-origin relative path or the fallback; blocks open redirects. */
export function safeNext(raw: string | string[] | null | undefined, fallback = "/continue"): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || value.length > 512) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback;
  try {
    const parsed = new URL(value, "http://internal.invalid");
    if (parsed.origin !== "http://internal.invalid") return fallback;
  } catch {
    return fallback;
  }
  return value;
}
