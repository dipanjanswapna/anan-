export type LoyaltyTier = "BRONZE" | "SILVER" | "GOLD" | "PLATINUM";

const PAISA_PER_POINT = 10_000n;
const SILVER_THRESHOLD = 500_000n;
const GOLD_THRESHOLD = 1_500_000n;
const PLATINUM_THRESHOLD = 3_000_000n;

export function pointsForDeliveredSpend(amountPaisa: bigint): number {
  if (amountPaisa <= 0n) return 0;
  return Number(amountPaisa / PAISA_PER_POINT);
}

export function loyaltyTierForSpend(lifetimeSpendPaisa: bigint): LoyaltyTier {
  if (lifetimeSpendPaisa >= PLATINUM_THRESHOLD) return "PLATINUM";
  if (lifetimeSpendPaisa >= GOLD_THRESHOLD) return "GOLD";
  if (lifetimeSpendPaisa >= SILVER_THRESHOLD) return "SILVER";
  return "BRONZE";
}
