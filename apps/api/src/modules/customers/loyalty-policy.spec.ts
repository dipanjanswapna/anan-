import { loyaltyTierForSpend, pointsForDeliveredSpend } from "./loyalty-policy";

describe("customer loyalty policy", () => {
  it("earns one point per full 10,000 paisa and rounds down", () => {
    expect(pointsForDeliveredSpend(9_999n)).toBe(0);
    expect(pointsForDeliveredSpend(10_000n)).toBe(1);
    expect(pointsForDeliveredSpend(29_999n)).toBe(2);
    expect(pointsForDeliveredSpend(100_000n)).toBe(10);
  });

  it("does not award points for zero or negative spend", () => {
    expect(pointsForDeliveredSpend(0n)).toBe(0);
    expect(pointsForDeliveredSpend(-10_000n)).toBe(0);
  });

  it("assigns tiers at exact lifetime spend thresholds", () => {
    expect(loyaltyTierForSpend(499_999n)).toBe("BRONZE");
    expect(loyaltyTierForSpend(500_000n)).toBe("SILVER");
    expect(loyaltyTierForSpend(1_499_999n)).toBe("SILVER");
    expect(loyaltyTierForSpend(1_500_000n)).toBe("GOLD");
    expect(loyaltyTierForSpend(2_999_999n)).toBe("GOLD");
    expect(loyaltyTierForSpend(3_000_000n)).toBe("PLATINUM");
  });
});
