const SENSITIVE = /(secret|token|password|passwd|authorization|cookie|api[-_]?key|private[-_]?key|otp|backup|signature|hash)/i;

export function redactMeta(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== "object") return typeof value === "string" && value.length > 300 ? `${value.slice(0, 300)}…` : value;
  if (depth > 4) return "[truncated]";
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redactMeta(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = SENSITIVE.test(k) ? "[redacted]" : redactMeta(v, depth + 1);
  return out;
}
