/**
 * Who may read a locally stored media key, and for how long the browser may
 * keep it.
 *
 * The open route `GET /media/*` exists so the storefront can show product and
 * CMS images from the local driver without an S3 bucket. It must never serve
 * private uploads: a chat attachment or a quarantined social upload has its
 * own authenticated route, and the raw key stays behind it. Serving those keys
 * here meant an old URL kept working forever, and the `immutable` one-year
 * cache header made the browser keep a copy even after access was gone.
 */

/** Key prefixes that are only readable through their authenticated route. */
export const PRIVATE_MEDIA_PREFIXES = [
  "chat/",
  "social/quarantine/",
  "social/local/",
  "attachments/",
] as const;

const MAX_KEY_LENGTH = 512;

export function isPrivateMediaKey(storageKey: string): boolean {
  return PRIVATE_MEDIA_PREFIXES.some((prefix) => storageKey.startsWith(prefix));
}

/** True when the key is safe to map to a file under the media root. */
export function isSafeMediaKey(storageKey: string): boolean {
  if (!storageKey || storageKey.length > MAX_KEY_LENGTH) return false;
  if (storageKey.startsWith("/") || storageKey.includes("\\") || storageKey.includes("..") || storageKey.includes("\0")) {
    return false;
  }
  return storageKey.split("/").every((part) => part.length > 0 && part !== ".");
}

/** The open route serves public keys only. */
export function localMediaRequestAllowed(storageKey: string): boolean {
  return isSafeMediaKey(storageKey) && !isPrivateMediaKey(storageKey);
}

/**
 * Public keys never change their bytes (the file name carries a random id), so
 * the browser may keep them for a year. A private response is never stored.
 */
export function localMediaCacheControl(storageKey: string): string {
  return isPrivateMediaKey(storageKey)
    ? "private, no-store"
    : "public, max-age=31536000, immutable";
}
