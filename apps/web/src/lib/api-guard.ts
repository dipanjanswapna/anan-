import { isSameOriginRequest, type SameOriginRequest } from "./same-origin";

/**
 * Central guard for Next.js API route handlers.
 *
 * - Every cookie-authenticated web API mutation must be same-origin.
 * - JSON/proxy bodies default to 1 MiB (same as the API JSON limit).
 * - Direct product image streams get 12 MiB; the API still enforces its 10 MB
 *   image cap after the proxy forwards the stream.
 * - The public MFS webhook forwarder is exempt from browser same-origin checks
 *   because the external forwarder sends the shared secret; the API validates
 *   that secret with a timing-safe compare.
 */

export const API_JSON_BODY_LIMIT_BYTES = 1024 * 1024;
export const API_UPLOAD_STREAM_BODY_LIMIT_BYTES = 12 * 1024 * 1024;

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const UPLOAD_STREAM_PATH = /^\/api\/(?:admin\/products\/[^/]+|seller\/products\/[^/]+)\/images\/direct\/stream$/;
const PUBLIC_WEBHOOK_PATHS = new Set(["/api/payments/mfs/webhook"]);

export type ApiGuardRequest = SameOriginRequest & {
  nextUrl: { pathname: string };
};

export type ApiGuardResult =
  | { ok: true }
  | { ok: false; status: number; message: string };

function normalizePath(pathname: string): string {
  if (pathname.length <= 1) return pathname;
  return pathname.replace(/\/+$/, "");
}

export function apiBodyLimitForPath(pathname: string): number {
  return UPLOAD_STREAM_PATH.test(normalizePath(pathname))
    ? API_UPLOAD_STREAM_BODY_LIMIT_BYTES
    : API_JSON_BODY_LIMIT_BYTES;
}

export function evaluateApiRequest(request: ApiGuardRequest): ApiGuardResult {
  const method = request.method.toUpperCase();
  if (!MUTATION_METHODS.has(method)) return { ok: true };

  const pathname = normalizePath(request.nextUrl.pathname);
  if (method === "POST" && PUBLIC_WEBHOOK_PATHS.has(pathname)) return { ok: true };

  if (!isSameOriginRequest(request)) {
    return { ok: false, status: 403, message: "Cross-site request rejected." };
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const length = Number(contentLength);
    if (!Number.isSafeInteger(length) || length < 0) {
      return { ok: false, status: 400, message: "Invalid Content-Length." };
    }
    if (length > apiBodyLimitForPath(pathname)) {
      return { ok: false, status: 413, message: "Request body is too large." };
    }
  }

  return { ok: true };
}
