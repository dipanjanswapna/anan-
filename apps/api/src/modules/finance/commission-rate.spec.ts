import { commissionPercent, effectiveCommissionRate } from "./commission-rate";

describe("effective commission rate", () => {
  it("uses the store rate when the store sets one", () => {
    expect(effectiveCommissionRate(800, 1000)).toBe(800);
    expect(effectiveCommissionRate(1500, 1000)).toBe(1500);
    expect(effectiveCommissionRate(1, 1000)).toBe(1);
  });

  it("falls back to the platform default when the store rate is 0", () => {
    expect(effectiveCommissionRate(0, 1000)).toBe(1000);
    expect(effectiveCommissionRate(null, 1200)).toBe(1200);
    expect(effectiveCommissionRate(undefined, 700)).toBe(700);
  });

  it("stays zero when nothing is configured", () => {
    expect(effectiveCommissionRate(0, 0)).toBe(0);
    expect(effectiveCommissionRate(null, null)).toBe(0);
    expect(effectiveCommissionRate(Number.NaN, 0)).toBe(0);
  });

  it("formats a rate as a percent", () => {
    expect(commissionPercent(800)).toBe("8.00%");
    expect(commissionPercent(0)).toBe("0.00%");
  });
});
