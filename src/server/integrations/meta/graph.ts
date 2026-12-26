import "server-only";
import { createHmac } from "node:crypto";
import { ProviderApiError, TokenExpiredError } from "../provider";

/** Pinned Graph API version. Review against Meta's deprecation schedule before each release. */
export const META_GRAPH_VERSION = "v24.0";
export const GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
const TIMEOUT_MS = 20_000;

type GraphErrorBody = { error?: { message?: string; type?: string; code?: number; error_subcode?: number; is_transient?: boolean; error_user_msg?: string } };

const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80000, 80001, 80002, 80003, 80004, 80005, 80006, 80008, 80009, 80014]);

export type GraphOptions = {
  method?: "GET" | "POST" | "DELETE";
  query?: Record<string, string | number | boolean | undefined>;
  form?: Record<string, string | number | boolean | undefined>;
  json?: unknown;
  token?: string;
  appSecret?: string;
};

const clean = (r: Record<string, string | number | boolean | undefined> | undefined) =>
  Object.entries(r ?? {})
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => [k, String(v)] as [string, string]);

/** Calls the Graph API. Access tokens travel in the Authorization header, never in URLs or logs. */
export async function graph<T>(path: string, opts: GraphOptions = {}): Promise<T> {
  const url = new URL(`${GRAPH_BASE}/${path.replace(/^\//, "")}`);
  for (const [k, v] of clean(opts.query)) url.searchParams.set(k, v);
  const headers: Record<string, string> = {};
  const form = new URLSearchParams(clean(opts.form));
  if (opts.token) {
    headers.Authorization = `Bearer ${opts.token}`;
    if (opts.appSecret) {
      const proof = createHmac("sha256", opts.appSecret).update(opts.token).digest("hex");
      if (opts.method === "POST" && opts.json === undefined) form.set("appsecret_proof", proof);
      else url.searchParams.set("appsecret_proof", proof);
    }
  }
  const method = opts.method ?? "GET";
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: method === "POST" ? { ...headers, "content-type": opts.json !== undefined ? "application/json" : "application/x-www-form-urlencoded" } : headers,
      body: method === "POST" ? (opts.json !== undefined ? JSON.stringify(opts.json) : form) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (e) {
    throw new ProviderApiError(`Meta request failed: ${e instanceof Error ? e.name : "network error"}`, 0, null, true);
  }
  const body = (await res.json().catch(() => null)) as (GraphErrorBody & T) | null;
  if (res.ok && body && !body.error) return body as T;
  const err = body?.error;
  if (err?.code === 190 || err?.type === "OAuthException" && (err.error_subcode === 463 || err.error_subcode === 467)) throw new TokenExpiredError(err?.message);
  const retryable = res.status >= 500 || res.status === 429 || !!err?.is_transient || (err?.code !== undefined && RATE_LIMIT_CODES.has(err.code));
  throw new ProviderApiError(err?.error_user_msg ?? err?.message ?? `Meta responded with HTTP ${res.status}`, res.status, err?.code !== undefined ? String(err.code) : null, retryable);
}

/** Converts a decimal money string ("1234.50") to integer minor units without floating-point error. */
export function decimalToMinor(value: string | number | undefined | null): number {
  if (value === undefined || value === null || value === "") return 0;
  const s = String(value).trim();
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return 0;
  const frac = (m[3] ?? "").padEnd(2, "0").slice(0, 2);
  const minor = Number(m[2]) * 100 + Number(frac);
  return m[1] ? -minor : minor;
}
