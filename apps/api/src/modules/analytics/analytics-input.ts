/**
 * Pure input rules for the performance and analytics system.
 *
 * Anonymous browser events are untrusted input. These helpers bound every
 * stored value: paths are short storefront paths without query strings, vitals
 * are rated on the server from fixed thresholds (never from the browser), and
 * API routes are normalised so one endpoint does not create one row per id.
 */

export const WEB_VITAL_METRICS = ["LCP", "INP", "CLS", "TTFB", "FCP"] as const;
export type WebVitalMetric = (typeof WEB_VITAL_METRICS)[number];

export const VITAL_RATINGS = ["GOOD", "NEEDS_IMPROVEMENT", "POOR"] as const;
export type VitalRating = (typeof VITAL_RATINGS)[number];

export const ANALYTICS_STATUS_CLASSES = ["2xx", "3xx", "4xx", "5xx", "other"] as const;
export type AnalyticsStatusClass = (typeof ANALYTICS_STATUS_CLASSES)[number];

/** Requests slower than this count in the slow-request metric. */
export const API_SLOW_REQUEST_MS = 1000;

/** Private surfaces are not storefront traffic and are never counted. */
const SKIPPED_PREFIXES = ["/admin", "/seller", "/api", "/_next"];

/** Accepted storefront path, or null when the value is not safe to store. */
export function normalizeAnalyticsPath(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  // Reject control characters before trimming, so "/products\n" is refused
  // instead of being silently cleaned into "/products".
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  let path = raw.trim();
  if (!path || path.length > 200) return null;
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (/[?#\s]/.test(path)) return null;
  if (path.length > 1) path = path.replace(/\/+$/, "") || "/";
  for (const prefix of SKIPPED_PREFIXES) {
    if (path === prefix || path.startsWith(`${prefix}/`)) return null;
  }
  return path;
}

/** A referrer is stored as a host name only, never a full URL with a query. */
export function normalizeReferrerHost(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const host = raw.trim().toLowerCase();
  if (!host || host.length > 100) return null;
  if (!/^[a-z0-9.-]+(?::\d{1,5})?$/.test(host)) return null;
  return host;
}

/** Server-side Core Web Vitals rating, using the official thresholds. */
export function vitalRating(metric: WebVitalMetric, value: number): VitalRating | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  const limits: Record<WebVitalMetric, [number, number]> = {
    LCP: [2500, 4000],
    INP: [200, 500],
    CLS: [0.1, 0.25],
    TTFB: [800, 1800],
    FCP: [1800, 3000],
  };
  const [good, needsImprovement] = limits[metric];
  if (value <= good) return "GOOD";
  if (value <= needsImprovement) return "NEEDS_IMPROVEMENT";
  return "POOR";
}

export function classifyStatus(statusCode: number): AnalyticsStatusClass {
  if (!Number.isInteger(statusCode) || statusCode < 100 || statusCode > 599) return "other";
  if (statusCode < 300) return "2xx";
  if (statusCode < 400) return "3xx";
  if (statusCode < 500) return "4xx";
  return "5xx";
}

/**
 * Collapses id-like path segments so `/api/v1/orders/abc123…` and
 * `/api/v1/orders/def456…` are reported as one route.
 */
export function normalizeApiRoute(raw: string | null | undefined): string {
  const withoutQuery = (raw ?? "").split("?")[0].trim();
  if (!withoutQuery) return "unmatched";
  const path = withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
  const normalized = path
    .split("/")
    .map((segment) =>
      /^(?:\d+|[0-9a-f]{8}-[0-9a-f-]{27,}|[0-9a-f]{8,}|[a-z0-9]{20,})$/i.test(segment) ? ":id" : segment,
    )
    .join("/");
  return normalized.slice(0, 160) || "unmatched";
}

/** Clamp the dashboard range to 1..90 days (default 7). */
export function clampAnalyticsDays(raw: string | number | null | undefined): number {
  const parsed = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(parsed)) return 7;
  return Math.max(1, Math.min(90, Math.trunc(parsed)));
}
