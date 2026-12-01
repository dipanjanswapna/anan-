import type { NextRequest } from "next/server";

/**
 * Cookie-authenticated writes must originate from this site.
 *
 * Browsers send `Origin` on cross-site requests; `SameSite=Lax` already blocks
 * most of them, and this check closes the gap for anything that is forwarded.
 * A missing header is accepted because same-origin fetches from non-browser
 * callers may omit it, and those callers carry no ambient browser credentials.
 */
export function isSameOriginRequest(request: NextRequest): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = request.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Authentication and account payloads are per-user and must never be cached. */
export function noStoreHeaders(): Record<string, string> {
  return {
    "Cache-Control": "no-store, max-age=0",
    Pragma: "no-cache",
  };
}
