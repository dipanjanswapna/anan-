import { serverFetch } from "./server-fetch";

/** Default wait for a same-origin API proxy request before it returns an error. */
export const PROXY_FETCH_TIMEOUT_MS = 30_000;

/**
 * Fetch the NestJS API from a Next.js route handler with a hard timeout.
 *
 * Keeps the caller's options and any caller-supplied signal. Streaming upload
 * and download routes do not use this helper because a timeout would cut off
 * an in-progress body transfer.
 */
export function proxyFetch(
  input: string | URL,
  init: RequestInit = {},
  timeoutMs = PROXY_FETCH_TIMEOUT_MS,
): Promise<Response> {
  return serverFetch(input, init, timeoutMs);
}
