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

/**
 * Wallet top-up and pay-from-wallet are not built (KI-011/KI-056): the
 * balance is refund/goodwill credit only. There is no wallet capability row
 * in the registry, so this notice is the single shared wording.
 */
export const WALLET_NOT_SPENDABLE_NOTICE =
  "Wallet top-ups are not enabled, and this balance cannot be spent at checkout yet. It records refund and goodwill credit only.";

/**
 * Payout disbursement is not built (KI-038): an administrator transfers
 * money outside ANAN and records the reference. No payout capability row
 * exists; `seller.earnings_release` covers release timing only.
 */
export const PAYOUT_MANUAL_NOTICE =
  "ANAN does not send money automatically. An administrator makes the transfer outside ANAN and records the external transfer reference here.";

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
