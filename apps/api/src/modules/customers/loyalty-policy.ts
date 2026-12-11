export type LoyaltyTier = "BRONZE" | "SILVER" | "GOLD" | "PLATINUM";

const PAISA_PER_POINT = 10_000n;
const SILVER_THRESHOLD = 500_000n;
const GOLD_THRESHOLD = 1_500_000n;
const PLATINUM_THRESHOLD = 3_000_000n;

export function pointsForDeliveredSpend(amountPaisa: bigint): number {
  if (amountPaisa <= 0n) return 0;
  return Number(amountPaisa / PAISA_PER_POINT);
}

/**
 * Points are valid for 24 months from the day they are earned. The expiry
 * sweep consumes whole ORDER_EARN rows oldest-first, so a member never loses
 * more points than the balance actually holds.
 */
export const POINTS_EXPIRY_MONTHS = 24;

/** Cutoff: earned rows at or before this instant are past their validity. */
export function pointsExpiryCutoff(now: Date, months: number = POINTS_EXPIRY_MONTHS): Date {
  const cutoff = new Date(now.getTime());
  cutoff.setMonth(cutoff.getMonth() - months);
  return cutoff;
}

export function loyaltyTierForSpend(lifetimeSpendPaisa: bigint): LoyaltyTier {
  if (lifetimeSpendPaisa >= PLATINUM_THRESHOLD) return "PLATINUM";
  if (lifetimeSpendPaisa >= GOLD_THRESHOLD) return "GOLD";
  if (lifetimeSpendPaisa >= SILVER_THRESHOLD) return "SILVER";
  return "BRONZE";
}
