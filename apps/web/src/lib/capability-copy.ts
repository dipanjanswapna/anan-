/**
 * Honest copy helpers for the platform capability registry
 * (`GET /api/v1/platform`, see docs/platform/capability-registry.md).
 *
 * Pure and client-safe: server pages pass the overview from
 * `getPlatformOverview()` (lib/platform.ts), client components pass the
 * `/api/platform` payload. When the registry cannot be read, callers supply
 * a fallback that makes no promise, so an outage never turns a planned
 * feature into a claimed one.
 */

export type CapabilityStatusLike = "LIVE" | "PARTIAL" | "PLANNED" | "TARGET";

export type CapabilityLike = {
  key: string;
  status: CapabilityStatusLike;
  summary: string;
};

export type CapabilityOverviewLike = { capabilities: CapabilityLike[] } | null | undefined;

/**
 * Registry summary for `key`, or `fallback` when the row is missing/blank.
 * PLANNED and TARGET rows are always suffixed so their summary can never be
 * read as an available feature.
 */
export function capabilityCopy(
  platform: CapabilityOverviewLike,
  key: string,
  fallback: string,
): string {
  const capability = platform?.capabilities.find((item) => item.key === key);
  const summary = capability?.summary?.trim();
  if (!capability || !summary) return fallback;
  if (capability.status === "PLANNED" || capability.status === "TARGET") {
    return `${summary} (Not available yet.)`;
  }
  return summary;
}

/** Registry key for wallet top-up / pay-from-wallet (seed-capabilities.ts). */
export const WALLET_CAPABILITY_KEY = "customer.wallet_spend";

/** Registry key for payout disbursement (seed-capabilities.ts). */
export const PAYOUT_CAPABILITY_KEY = "seller.payout_disbursement";

/**
 * Fallback only, for when the registry cannot be read: wallet top-up and
 * pay-from-wallet are not built (KI-011/KI-056), so the balance is
 * refund/goodwill credit only. The seeded `customer.wallet_spend` row
 * (PARTIAL) carries the same wording; surfaces read it via walletNotice().
 */
export const WALLET_NOTICE_FALLBACK =
  "Wallet top-ups are not enabled, and this balance cannot be spent at checkout yet. It records refund and goodwill credit only.";

/**
 * Fallback only: payout disbursement is not built (KI-038), so an
 * administrator transfers money outside ANAN and records the reference.
 * The seeded `seller.payout_disbursement` row (PARTIAL) carries the same
 * wording; surfaces read it via payoutNotice().
 */
export const PAYOUT_NOTICE_FALLBACK =
  "ANAN does not send money automatically. An administrator makes the transfer outside ANAN and records the external transfer reference here.";

/** Wallet notice from the registry, honest fallback when unreadable. */
export function walletNotice(platform: CapabilityOverviewLike): string {
  return capabilityCopy(platform, WALLET_CAPABILITY_KEY, WALLET_NOTICE_FALLBACK);
}

/** Payout notice from the registry, honest fallback when unreadable. */
export function payoutNotice(platform: CapabilityOverviewLike): string {
  return capabilityCopy(platform, PAYOUT_CAPABILITY_KEY, PAYOUT_NOTICE_FALLBACK);
}

/** Registry key for social post media limits (seed-capabilities.ts). */
export const SOCIAL_MEDIA_CAPABILITY_KEY = "social.one_media";

/** Registry key for shoppable social posts (seed-capabilities.ts). */
export const SOCIAL_COMMERCE_CAPABILITY_KEY = "social.commerce";

/**
 * Fallback only, for when the registry cannot be read: the create UI and
 * the compose endpoint both allow a carousel of up to 10 photos or one
 * video per post, with moderation before publishing. The seeded
 * `social.one_media` row carries the same wording.
 */
export const SOCIAL_MEDIA_NOTICE_FALLBACK =
  "A post can hold a carousel of up to 10 photos, or one video. Posts are reviewed by ANAN moderation before publishing.";

/**
 * Fallback only: posts and reels must tag at least one approved product
 * (the compose endpoint refuses otherwise); stories may tag optionally.
 */
export const SOCIAL_COMMERCE_NOTICE_FALLBACK =
  "Every post and reel tags at least one approved ANAN product, so shoppers can open that product from the post. A purchase from a tagged product is recorded against the post, but creators do not earn money from it yet.";

/**
 * The pre-batch-5 `social.one_media` row claimed one media item per post.
 * Until the corrected seed has run against a database, that stale summary
 * must never reach the create page, so it is treated as unreadable.
 */
const STALE_SOCIAL_MEDIA_COPY = /\bone[\s-]+(media|photo|image|picture)\b[^.]*\bper post\b/i;

/** Social media notice from the registry, honest fallback when unreadable or stale. */
export function socialMediaNotice(platform: CapabilityOverviewLike): string {
  const capability = platform?.capabilities.find((item) => item.key === SOCIAL_MEDIA_CAPABILITY_KEY);
  if (capability && STALE_SOCIAL_MEDIA_COPY.test(capability.summary ?? "")) {
    return SOCIAL_MEDIA_NOTICE_FALLBACK;
  }
  return capabilityCopy(platform, SOCIAL_MEDIA_CAPABILITY_KEY, SOCIAL_MEDIA_NOTICE_FALLBACK);
}

/** Shoppable-post notice from the registry, honest fallback when unreadable. */
export function socialCommerceNotice(platform: CapabilityOverviewLike): string {
  return capabilityCopy(platform, SOCIAL_COMMERCE_CAPABILITY_KEY, SOCIAL_COMMERCE_NOTICE_FALLBACK);
}

/**
 * Digital orders are paid manually: staff verify the payment reference
 * before anything is released. No online gateway payment is proven for
 * this surface, so copy must not promise one.
 */
export const DIGITAL_PAYMENT_NOTICE =
  "Payment is completed manually after ordering: ANAN staff verify the payment reference before any code, download or top-up is released. No card details are collected here.";

export type DigitalDeliveryMode = "CODE_POOL" | "MANUAL" | "PROVIDER_API" | "INSTANT_DOWNLOAD";

/** Delivery-route labels that never promise instant or provider fulfilment. */
export function digitalDeliveryLabel(mode: DigitalDeliveryMode): string {
  switch (mode) {
    case "CODE_POOL":
      return "Code from ANAN stock";
    case "MANUAL":
      return "Operator delivery";
    case "PROVIDER_API":
      return "Operator-confirmed delivery";
    case "INSTANT_DOWNLOAD":
      return "Download after verification";
  }
}

/** The per-product SLA is a target counted from staff payment verification. */
export function digitalSlaText(slaMinutes: number): string {
  return `Delivery target: within ${slaMinutes} min after staff verify payment. This is a target, not a guarantee.`;
}
