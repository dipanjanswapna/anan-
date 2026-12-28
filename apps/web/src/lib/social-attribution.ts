/**
 * Social sale attribution token handling (KI-042).
 *
 * A tagged-product click returns a single-use attribution token; the
 * browser keeps the latest one (last click wins) until it expires and
 * sends it with checkout. The server validates it and records the sale
 * against the creator's post — an absent or stale token simply means a
 * normal checkout. No creator earnings are promised by this flow.
 */

const STORAGE_KEY = "anan:social-attribution";
const TOKEN_PATTERN = /^sat_[A-Za-z0-9_-]{43}$/;

type StoredAttribution = { token: string; expiresAt: string };

/** Record a tagged-product click and keep the minted token for checkout. */
export function recordSocialProductClick(postId: string, productId: string): void {
  fetch(`/api/social/posts/${encodeURIComponent(postId)}/products/${encodeURIComponent(productId)}/click`, {
    method: "POST",
  })
    .then(async (response) => {
      if (!response.ok) return;
      const data = (await response.json().catch(() => null)) as
        | { attributionToken?: unknown; attributionExpiresAt?: unknown }
        | null;
      if (
        typeof data?.attributionToken === "string" &&
        TOKEN_PATTERN.test(data.attributionToken) &&
        typeof data?.attributionExpiresAt === "string"
      ) {
        const stored: StoredAttribution = {
          token: data.attributionToken,
          expiresAt: data.attributionExpiresAt,
        };
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
      }
    })
    .catch(() => undefined);
}

/** The stored token for checkout, or undefined when absent/expired. */
export function socialAttributionToken(now = Date.now()): string | undefined {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return undefined;
    const stored = JSON.parse(raw) as Partial<StoredAttribution>;
    if (
      typeof stored.token !== "string" ||
      !TOKEN_PATTERN.test(stored.token) ||
      typeof stored.expiresAt !== "string" ||
      Date.parse(stored.expiresAt) <= now
    ) {
      window.localStorage.removeItem(STORAGE_KEY);
      return undefined;
    }
    return stored.token;
  } catch {
    return undefined;
  }
}

/** Drop the token after a placed order (it is single-use server-side). */
export function clearSocialAttributionToken(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage unavailable; the server-side single-use rule still applies.
  }
}
