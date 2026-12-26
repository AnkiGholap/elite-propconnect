export const MAX_ATTEMPTS = 6;
export const STALE_LOCK_MS = 5 * 60_000;
export const HANDLER_TIMEOUT_MS = 30_000;
const BASE_BACKOFF_MS = 30_000;
const MAX_BACKOFF_MS = 60 * 60_000;

/** Delay before the next try after the given (1-based) failed attempt: 30s, 1m, 2m, 4m ... capped at 1h. */
export const backoffMs = (attempts: number) => Math.min(BASE_BACKOFF_MS * 2 ** Math.max(0, attempts - 1), MAX_BACKOFF_MS);
