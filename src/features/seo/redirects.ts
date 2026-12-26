import { z } from "zod";

export const REDIRECT_STATUSES = [301, 302, 307, 308] as const;
export const MAX_REDIRECT_RULES = 500;
const MAX_HOPS = 5;
const BLOCKED_SOURCE_PREFIXES = ["/admin", "/api", "/_next"];

export type RedirectRule = {
  id: string;
  from: string;
  to: string;
  status: (typeof REDIRECT_STATUSES)[number];
  note?: string;
  enabled: boolean;
};

const UNSAFE_CHARS = new RegExp("[\\u0000-\\u001f\\u007f\\\\\\s<>\"'`]");

/** Normalises a request path: leading slash, no query/hash, no trailing slash (except root). Returns null if unsafe. */
export function normalizePath(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value.startsWith("/") || value.startsWith("//") || value.length > 500) return null;
  const path = value.split(/[?#]/)[0]!;
  if (UNSAFE_CHARS.test(path) || path.includes("/../") || path.endsWith("/..") || path.includes("/./")) return null;
  const trimmed = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return trimmed || "/";
}

export type TargetCheck = { ok: true; target: string } | { ok: false; reason: string };

/**
 * A redirect target must stay on this site: a root-relative path, or an absolute URL whose origin equals `appUrl`
 * (which is reduced to its path). Everything else (other hosts, protocol-relative, backslashes, javascript:/data:) is rejected.
 */
export function validateTarget(raw: string, appUrl: string): TargetCheck {
  if (typeof raw !== "string") return { ok: false, reason: "Target is required" };
  const value = raw.trim();
  if (!value) return { ok: false, reason: "Target is required" };
  if (value.length > 600) return { ok: false, reason: "Target is too long" };
  if (UNSAFE_CHARS.test(value)) return { ok: false, reason: "Target contains characters that are not allowed" };
  if (value.startsWith("//")) return { ok: false, reason: "Protocol-relative targets are not allowed" };

  let pathAndQuery: string;
  if (value.startsWith("/")) {
    pathAndQuery = value;
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    let url: URL;
    let site: URL;
    try {
      url = new URL(value);
      site = new URL(appUrl);
    } catch {
      return { ok: false, reason: "Target is not a valid URL" };
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, reason: "Only http(s) targets on this site are allowed" };
    if (url.username || url.password) return { ok: false, reason: "Target must not contain credentials" };
    if (url.origin !== site.origin) return { ok: false, reason: "Target must be on this site" };
    pathAndQuery = `${url.pathname}${url.search}`;
  } else {
    return { ok: false, reason: "Target must start with /" };
  }
  if (pathAndQuery.startsWith("//")) return { ok: false, reason: "Protocol-relative targets are not allowed" };
  const path = normalizePath(pathAndQuery);
  if (!path) return { ok: false, reason: "Target path is not valid" };
  const queryRaw = pathAndQuery.includes("?") ? pathAndQuery.split("?")[1]!.split("#")[0]! : "";
  return { ok: true, target: queryRaw ? `${path}?${queryRaw}` : path };
}

export type RuleIssue = { kind: "loop" | "duplicate" | "chain" | "self" | "blocked"; ruleIds: string[]; message: string; severity: "error" | "warning" };

const pathOf = (target: string) => normalizePath(target) ?? target;

/** Detects loops, self-redirects, duplicate sources, blocked sources and multi-hop chains among enabled rules. */
export function analyseRules(rules: RedirectRule[]): RuleIssue[] {
  const issues: RuleIssue[] = [];
  const bySource = new Map<string, RedirectRule>();
  for (const r of rules) {
    if (BLOCKED_SOURCE_PREFIXES.some((p) => r.from === p || r.from.startsWith(`${p}/`))) {
      issues.push({ kind: "blocked", ruleIds: [r.id], severity: "error", message: `${r.from} cannot be redirected` });
    }
    if (!r.enabled) continue;
    if (pathOf(r.to) === r.from) {
      issues.push({ kind: "self", ruleIds: [r.id], severity: "error", message: `${r.from} redirects to itself` });
      continue;
    }
    const prior = bySource.get(r.from);
    if (prior) issues.push({ kind: "duplicate", ruleIds: [prior.id, r.id], severity: "error", message: `${r.from} is defined more than once` });
    else bySource.set(r.from, r);
  }

  const reported = new Set<string>();
  const inLoop = new Set<string>();
  for (const start of bySource.values()) {
    const seen: RedirectRule[] = [];
    let cur: RedirectRule | undefined = start;
    while (cur) {
      if (seen.includes(cur)) {
        const cycle = seen.slice(seen.indexOf(cur));
        cycle.forEach((c) => inLoop.add(c.id));
        const key = cycle.map((c) => c.id).sort().join("|");
        if (!reported.has(key)) {
          reported.add(key);
          issues.push({ kind: "loop", ruleIds: cycle.map((c) => c.id), severity: "error", message: `Redirect loop: ${[...cycle.map((c) => c.from), cycle[0]!.from].join(" -> ")}` });
        }
        break;
      }
      seen.push(cur);
      cur = bySource.get(pathOf(cur.to));
    }
    if (seen.length > 1 && !seen.some((s) => inLoop.has(s.id))) {
      issues.push({
        kind: "chain",
        ruleIds: seen.map((s) => s.id),
        severity: seen.length > MAX_HOPS ? "error" : "warning",
        message: `Redirect chain of ${seen.length} hops starting at ${start.from}; point it straight at the final target`,
      });
    }
  }
  return issues;
}

export function hasBlockingIssues(issues: RuleIssue[]) {
  return issues.some((i) => i.severity === "error");
}

export type ResolvedRedirect = { to: string; status: RedirectRule["status"] };

/** Follows enabled rules from `path` (collapsing chains); returns null when nothing matches or a loop is hit. */
export function resolveWithRules(rules: RedirectRule[], path: string): ResolvedRedirect | null {
  const start = normalizePath(path);
  if (!start) return null;
  const map = new Map<string, RedirectRule>();
  for (const r of rules) if (r.enabled && !map.has(r.from)) map.set(r.from, r);
  let hit = map.get(start);
  if (!hit) return null;
  const visited = new Set<string>([start]);
  let last = hit;
  for (let i = 0; i < MAX_HOPS && hit; i++) {
    last = hit;
    const next = pathOf(hit.to);
    if (visited.has(next)) return null;
    visited.add(next);
    hit = map.get(next);
  }
  if (hit) return null;
  return { to: last.to, status: last.status };
}

export const redirectInputSchema = z.object({
  from: z.string().trim().min(1, "Source path is required").max(500),
  to: z.string().trim().min(1, "Target is required").max(600),
  status: z.union([z.literal(301), z.literal(302), z.literal(307), z.literal(308)]).default(301),
  note: z.string().trim().max(200).optional(),
  enabled: z.boolean().default(true),
});
export type RedirectInput = z.infer<typeof redirectInputSchema>;
