/** The user-facing text when ADO can't be reached or answers with a temporary error. */
export const ADO_NOT_RESPONDING = "Azure DevOps is not responding right now — try again in a moment";

/** Default timeout for a call to ADO (ADO_TIMEOUT_MS overrides it, see config.ts). */
export const DEFAULT_ADO_TIMEOUT_MS = 15_000;

let adoTimeoutMs = DEFAULT_ADO_TIMEOUT_MS;

/** Set once at startup from the configuration (ADO_TIMEOUT_MS). */
export function setAdoTimeoutMs(ms: number): void {
  adoTimeoutMs = ms;
}

/**
 * All of the engine's fetch calls go through here: to ADO (the user's token) and to
 * the AI provider (the personal or shared AI key).
 * `redirect: "error"`: a redirect throws instead of being followed, so the
 * token is never sent on to another address (we do not rely on the runtime
 * dropping Authorization when the host changes). The throw shows up as a network error
 * — the same "not responding" path as before. `init.redirect` cannot turn off the protection.
 * Timeout: the caller's signal is combined with the ADO timeout, so an ADO that
 * never responds does not keep the call (and the chat turn) open. The timeout throws
 * a TimeoutError, the same "not responding" path as a network error. `timeoutMs: null`
 * turns it off (the AI provider has its own, longer one).
 */
export function adoFetch(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit = {},
  opts: { timeoutMs?: number | null } = {},
): Promise<Response> {
  const ms = opts.timeoutMs === undefined ? adoTimeoutMs : opts.timeoutMs;
  const signals = [init.signal, ms === null ? null : AbortSignal.timeout(ms)].filter((s): s is AbortSignal => Boolean(s));
  const signal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];
  return fetchFn(url, { ...init, redirect: "error", ...(signal ? { signal } : {}) });
}

/** ADO's read replica: list, search and summary queries may be served slightly stale, which spares ADO and lowers the
 * risk of 429. Never on an existence or project check right before a suggestion (those stay strongly consistent). */
export const EVENTUAL_READ = { "X-VSS-ReadConsistencyLevel": "Eventual" } as const;

/** The longest Retry-After a read waits for; a longer one gives up at once (the user is waiting). */
export const READ_RETRY_MAX_WAIT_MS = 2000;
/** The wait when a 503, or a 429 without Retry-After, is retried. */
const READ_RETRY_DEFAULT_WAIT_MS = 500;

/** POSTs that only read: WIQL, workitemsbatch and the Search API. */
const READ_ONLY_POSTS = [/^[^?]*\/_apis\/wit\/wiql(\/[^/?]*)?(\?|$)/i, /^[^?]*\/_apis\/wit\/workitemsbatch(\?|$)/i, /^[^?]*\/_apis\/search\/\w+searchresults(\?|$)/i];

/** A call that may be repeated without risk: a GET, or a POST to a read-only query endpoint. Never a write. */
export function isRepeatableRead(url: string, method: string | undefined): boolean {
  const m = (method ?? "GET").toUpperCase();
  return m === "GET" || (m === "POST" && READ_ONLY_POSTS.some((r) => r.test(url)));
}

/** Retry-After (seconds or an HTTP date) → the wait in ms; missing or unreadable → the default; over the cap → null. */
function retryWaitMs(header: string | null | undefined): number | null {
  let ms = READ_RETRY_DEFAULT_WAIT_MS;
  const value = header?.trim();
  if (value) {
    if (/^\d+$/.test(value)) ms = Number(value) * 1000;
    else if (!Number.isNaN(Date.parse(value))) ms = Math.max(0, Date.parse(value) - Date.now());
  }
  return ms <= READ_RETRY_MAX_WAIT_MS ? ms : null;
}

/** Waits `ms`; rejects at once with the signal's reason when it aborts. */
function wait(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * adoFetch for idempotent reads, with ONE retry when ADO answers 429 (throttled; Retry-After honored up to
 * READ_RETRY_MAX_WAIT_MS, otherwise the 429 is returned at once) or 503. Only GETs and read-only query POSTs
 * (isRepeatableRead) are retried — a write is never repeated, so writes keep using adoFetch. One ADO timeout covers
 * both attempts and the wait, and the caller's signal (the user stopping the chat) aborts the wait at once.
 */
export async function adoReadFetch(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit = {},
  opts: { timeoutMs?: number | null } = {},
): Promise<Response> {
  const ms = opts.timeoutMs === undefined ? adoTimeoutMs : opts.timeoutMs;
  const signals = [init.signal, ms === null ? null : AbortSignal.timeout(ms)].filter((s): s is AbortSignal => Boolean(s));
  const signal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];
  const call = () => adoFetch(fetchFn, url, { ...init, ...(signal ? { signal } : {}) }, { timeoutMs: null });
  const first = await call();
  if ((first.status !== 429 && first.status !== 503) || !isRepeatableRead(url, init.method)) return first;
  // Test doubles may lack headers; a real Response always has them.
  const delay = retryWaitMs((first.headers as Headers | undefined)?.get("Retry-After"));
  if (delay === null) return first;
  // Release the first response before waiting, so a stop during the wait doesn't keep its connection.
  await first.body?.cancel().catch(() => {});
  await wait(delay, signal);
  return call();
}
