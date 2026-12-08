import { normalizeDivision, priceDelivery, resolveDeliveryRate, type DeliveryRateRow } from "./delivery-pricing";

const dhaka: DeliveryRateRow = { division: "DHAKA", feePaisa: 7000n, freeAboveSubtotalPaisa: 200000n, minDays: 1, maxDays: 3 };
const sylhet: DeliveryRateRow = { division: "SYLHET", feePaisa: 12000n, freeAboveSubtotalPaisa: null, minDays: 3, maxDays: 5 };
const fallback: DeliveryRateRow = { division: "DEFAULT", feePaisa: 15000n, freeAboveSubtotalPaisa: null, minDays: 4, maxDays: 6 };
const rates = [dhaka, sylhet, fallback];

describe("delivery pricing", () => {
  it("normalises spelling, case and Bangla division names", () => {
    expect(normalizeDivision(" dhaka ")).toBe("DHAKA");
    expect(normalizeDivision("Chittagong")).toBe("CHATTOGRAM");
    expect(normalizeDivision("Barisal")).toBe("BARISHAL");
    expect(normalizeDivision("ঢাকা")).toBe("DHAKA");
    expect(normalizeDivision("Cox's Bazar")).toBe("COX_S_BAZAR");
    expect(normalizeDivision("")).toBe("");
  });

  it("matches a division regardless of how the address spells it", () => {
    expect(resolveDeliveryRate(rates, "Sylhet")).toBe(sylhet);
    expect(resolveDeliveryRate(rates, "ঢাকা")).toBe(dhaka);
  });

  it("uses DEFAULT for a recognised division that has no rate row", () => {
    expect(normalizeDivision("Chittagong")).toBe("CHATTOGRAM");
    expect(resolveDeliveryRate(rates, "Chittagong")).toBe(fallback);
  });

  it("falls back to DEFAULT, never to another division's fee", () => {
    expect(resolveDeliveryRate(rates, "Cox's Bazar")).toBe(fallback);
    expect(resolveDeliveryRate(rates, "")).toBe(fallback);
    expect(resolveDeliveryRate(rates, "Nowhere")).toBe(fallback);
    expect(resolveDeliveryRate(rates.filter((rate) => rate !== fallback), "Nowhere")).toBeNull();
  });

  it("charges the fee below the free-delivery threshold", () => {
    expect(priceDelivery(dhaka, 199999n)).toEqual({ feePaisa: 7000n, freeShippingApplied: false, minDays: 1, maxDays: 3 });
  });

  it("waives the fee at or above the threshold", () => {
    expect(priceDelivery(dhaka, 200000n)).toEqual({ feePaisa: 0n, freeShippingApplied: true, minDays: 1, maxDays: 3 });
    expect(priceDelivery(dhaka, 500000n).feePaisa).toBe(0n);
  });

  it("keeps a flat fee when no threshold is configured", () => {
    expect(priceDelivery(sylhet, 10_000_000n).feePaisa).toBe(12000n);
    expect(priceDelivery({ ...sylhet, freeAboveSubtotalPaisa: 0n }, 0n).feePaisa).toBe(0n);
  });
});
