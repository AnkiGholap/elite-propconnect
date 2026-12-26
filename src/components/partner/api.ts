export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; message: string; fields: Record<string, string>; data: unknown };

/** Browser fetch wrapper that maps the API error envelope to a message and per-field errors. */
export async function api<T = unknown>(url: string, init: { method?: string; body?: unknown; form?: FormData } = {}): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method: init.method ?? (init.body !== undefined || init.form ? "POST" : "GET"),
      headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
      credentials: "same-origin",
    });
    if (res.status === 204) return { ok: true, status: 204, data: undefined as T };
    const data = await res.json().catch(() => null);
    if (res.ok) return { ok: true, status: res.status, data: data as T };
    const err = (data as { error?: { message?: string; fields?: Record<string, string> } } | null)?.error;
    const fallback =
      res.status === 401 ? "Your session has expired. Sign in again." : res.status === 403 ? "You do not have access to do this." : res.status === 429 ? "Too many attempts. Please wait a few minutes." : "Something went wrong. Please try again.";
    return { ok: false, status: res.status, message: err?.message && res.status !== 500 ? err.message : fallback, fields: err?.fields ?? {}, data };
  } catch {
    return { ok: false, status: 0, message: "Network error. Check your connection and try again.", fields: {}, data: null };
  }
}
