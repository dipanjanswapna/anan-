export const SERVER_FETCH_TIMEOUT_MS = 8000;

/**
 * Server-side API read with a hard timeout.
 *
 * A cold or slow API must not hold a page render open until the platform
 * kills the request. The homepage monitor hit its 30s no-headers limit on
 * 2026-12-26 because the homepage JSON helper had no fetch timeout.
 * Callers keep their own cache/revalidate options and fallback handling.
 */
export function serverFetch(
  input: string | URL,
  init: RequestInit = {},
  timeoutMs = SERVER_FETCH_TIMEOUT_MS,
): Promise<Response> {
  // A caller that already owns an abort signal keeps it.
  if (init.signal) return fetch(input, init);
  return fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) });
}
