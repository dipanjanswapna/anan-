/**
 * Minimal request shape used by cookie-authenticated CSRF checks.
 * NextRequest and lightweight unit-test doubles both satisfy it.
 */
export type SameOriginRequest = {
  method: string;
  headers: { get(name: string): string | null };
};

/**
 * Cookie-authenticated writes must originate from this site.
 *
 * Browsers send `Origin` on cross-site requests; `SameSite=Lax` already blocks
 * most of them, and this check closes the gap for anything that is forwarded.
 * A missing header is accepted because same-origin fetches from non-browser
 * callers may omit it, and those callers carry no ambient browser credentials.
 *
 * Trusted deployment origins can be allowlisted explicitly through
 * `ANAN_TRUSTED_ORIGINS` (comma-separated) and `ANAN_APP_ORIGIN`. These are
 * the only sources of trusted origin data: arbitrary `X-Forwarded-*` headers
 * are never trusted, and no wildcard matching is performed.
 */

function parseOrigin(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (!url.hostname) return null;
  // Normalise to origin (scheme + host + port) and strip any path/query.
  const port = url.port ? `:${url.port}` : "";
  return `${url.protocol}//${url.hostname}${port}`;
}

export function trustedOrigins(): string[] {
  const raw = [process.env.ANAN_APP_ORIGIN ?? "", process.env.ANAN_TRUSTED_ORIGINS ?? ""]
    .join(",")
    .split(",")
    .map((entry) => parseOrigin(entry))
    .filter((value): value is string => Boolean(value));
  return Array.from(new Set(raw));
}

export function isSameOriginRequest(request: SameOriginRequest): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.pathname !== "/" || parsed.search || parsed.hash) return false;
  const parsedOrigin = parsed.origin;

  const host = request.headers.get("host");
  if (host) {
    try {
      const originHost = new URL(parsedOrigin).host.toLowerCase();
      if (originHost === host.trim().toLowerCase()) return true;
    } catch {
      // fall through to allowlist
    }
  }

  const allowed = trustedOrigins();
  if (allowed.includes(parsedOrigin)) return true;
  return false;
}

/**
 * Whether the session cookie may be marked Secure.
 *
 * A developer running `next start` over plain HTTP (for example on
 * http://localhost) knows that local state. A production deployment that has
 * no explicit HTTPS origin configured, and no HTTPS signal from the request,
 * must never issue a session cookie without Secure: the cookie would travel
 * over plain HTTP and a network observer could copy it. In production we
 * therefore default to Secure and only allow the explicit local-HTTP
 * exception when the app origin is configured as plain HTTP.
 */
export function cookieSecure(request?: { url?: string; headers?: { get(name: string): string | null } }): boolean {
  const origin = (process.env.ANAN_APP_ORIGIN ?? "").trim();
  if (origin) return origin.toLowerCase().startsWith("https://");
  if (request?.headers?.get("x-forwarded-proto")?.toLowerCase() === "https") return true;
  try {
    if (request?.url && new URL(request.url).protocol === "https:") return true;
  } catch {
    // ignore malformed URL and fall through to the environment default
  }
  return process.env.NODE_ENV === "production";
}

/** Authentication and account payloads are per-user and must never be cached. */
export function noStoreHeaders(): Record<string, string> {
  return {
    "Cache-Control": "no-store, max-age=0",
    Pragma: "no-cache",
  };
}