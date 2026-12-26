export type ApiError = { code: string; message: string; fields?: Record<string, string>; status: number };
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

type ErrorBody = { error?: { code?: string; message?: string; fields?: Record<string, string> } } | null;

/** Same-origin JSON call to the admin API. Never throws; network failures become an error result. */
export async function callApi<T = unknown>(url: string, method: "GET" | "POST" | "PATCH" | "DELETE", body?: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
    });
    const data: unknown = await res.json().catch(() => null);
    if (res.ok) return { ok: true, data: data as T };
    const e = (data as ErrorBody)?.error;
    return { ok: false, error: { status: res.status, code: e?.code ?? "error", message: e?.message ?? "Request failed", fields: e?.fields } };
  } catch {
    return { ok: false, error: { status: 0, code: "network", message: "Network error. Check your connection and try again." } };
  }
}

export type UploadResult = { key: string; mimeType: string; sizeBytes: number; isPublic: boolean };

export async function uploadFile(file: File, purpose: string): Promise<ApiResult<UploadResult>> {
  const form = new FormData();
  form.set("purpose", purpose);
  form.set("file", file);
  try {
    const res = await fetch("/api/uploads", { method: "POST", body: form, credentials: "same-origin" });
    const data: unknown = await res.json().catch(() => null);
    if (res.ok) return { ok: true, data: data as UploadResult };
    const e = (data as ErrorBody)?.error;
    return { ok: false, error: { status: res.status, code: e?.code ?? "error", message: e?.message ?? "Upload failed" } };
  } catch {
    return { ok: false, error: { status: 0, code: "network", message: "Network error. Upload did not complete." } };
  }
}

export const fileUrl = (key: string) => `/api/uploads/${key.split("/").map(encodeURIComponent).join("/")}`;
