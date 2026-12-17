/**
 * Pure client-side rules for anonymous performance and analytics tracking.
 * The same limits are enforced again on the API; these helpers keep unwanted
 * paths and payloads from leaving the browser at all.
 */

export const ANALYTICS_PATH_MAX_LENGTH = 200;
const PRIVATE_PREFIXES = ["/admin", "/seller", "/api", "/_next"];

/** Storefront pages only: private workspaces and API routes are not tracked. */
export function isTrackablePath(pathname: string | null | undefined): boolean {
  if (typeof pathname !== "string" || !pathname.startsWith("/") || pathname.startsWith("//")) return false;
  if (pathname.length > ANALYTICS_PATH_MAX_LENGTH) return false;
  return !PRIVATE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/** Canonical page key: no query, hash, whitespace or trailing slash. */
export function analyticsPagePath(pathname: string): string | null {
  if (!isTrackablePath(pathname)) return null;
  const clean = pathname.split(/[?#]/)[0]?.trim() ?? "";
  if (!clean || /[\u0000-\u001f\u007f]/.test(clean) || !isTrackablePath(clean)) return null;
  return clean.length > 1 ? clean.replace(/\/+$/, "") || "/" : "/";
}

/** Only a foreign host name is sent as the referrer; same-site referrals are dropped. */
export function referrerHostFor(referrer: string, currentHost: string): string | null {
  if (!referrer) return null;
  try {
    const url = new URL(referrer);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const host = url.host.toLowerCase();
    if (!host || host === currentHost.toLowerCase()) return null;
    return host.length <= 100 ? host : null;
  } catch {
    return null;
  }
}

/** Tracking is opt-in through the analytics cookie consent and honours Do Not Track. */
export function canTrackAnalytics(input: {
  analyticsConsent: boolean;
  doNotTrack: boolean;
  pathname: string | null | undefined;
}): boolean {
  if (!input.analyticsConsent || input.doNotTrack) return false;
  return isTrackablePath(input.pathname);
}
