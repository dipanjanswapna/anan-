import { quotePublicDelivery, type PublicDeliveryRuleRow } from "./public-delivery-quote";

const dhaka = { division: "DHAKA", feePaisa: 7000n, freeAboveSubtotalPaisa: null, weightFeePerStepPaisa: 0n, minDays: 1, maxDays: 3 };

function rule(overrides: Partial<PublicDeliveryRuleRow>): PublicDeliveryRuleRow {
  return {
    id: "rule-1",
    kind: "MIN_ORDER",
    scope: "WHOLE_SHIPMENT",
    funding: "PLATFORM",
    sellerSharePercent: null,
    allowCouponsOnTop: true,
    thresholdPaisa: null,
    minQuantity: 1,
    minOrderPaisa: null,
    maxSubsidyPaisa: null,
    divisions: [],
    sellerId: null,
    targets: [],
    ...overrides,
  };
}

describe("public delivery quote", () => {
  it("charges the zone fee when there is no weight charge and no offer", () => {
    const quote = quotePublicDelivery({ rate: dhaka, subtotalPaisa: 50000n, weightGrams: 0, minOrderRules: [], productRules: [] });
    expect(quote.feePaisa).toBe(7000n);
    expect(quote.baseFeePaisa).toBe(7000n);
    expect(quote.weightFeePaisa).toBe(0n);
    expect(quote.feeBeforeDiscountPaisa).toBe(7000n);
    expect(quote.freeShippingApplied).toBe(false);
    expect(quote.subsidy).toBeNull();
    expect(quote.minDays).toBe(1);
    expect(quote.maxDays).toBe(3);
  });

  it("adds the per-500g weight charge to the fee before offers", () => {
    const quote = quotePublicDelivery({
      rate: { ...dhaka, weightFeePerStepPaisa: 1000n },
      subtotalPaisa: 50000n,
      weightGrams: 1200,
      minOrderRules: [],
      productRules: [],
    });
    expect(quote.billableWeightGrams).toBe(1500);
    expect(quote.weightFeePaisa).toBe(3000n);
    expect(quote.feeBeforeDiscountPaisa).toBe(10000n);
    expect(quote.feePaisa).toBe(10000n);
  });

  it("waives the whole fee including the weight charge when a minimum-order rule is met", () => {
    const quote = quotePublicDelivery({
      rate: { ...dhaka, weightFeePerStepPaisa: 1000n },
      subtotalPaisa: 120000n,
      weightGrams: 1200,
      minOrderRules: [rule({ thresholdPaisa: 100000n })],
      productRules: [],
    });
    expect(quote.feeBeforeDiscountPaisa).toBe(10000n);
    expect(quote.feePaisa).toBe(0n);
    expect(quote.freeShippingApplied).toBe(true);
    expect(quote.subsidy).toMatchObject({ source: "MIN_ORDER", ruleId: "rule-1", amountPaisa: 10000n, funding: "PLATFORM" });
  });

  it("caps a partial offer at maxSubsidyPaisa instead of calling it free", () => {
    const quote = quotePublicDelivery({
      rate: { ...dhaka, weightFeePerStepPaisa: 1000n },
      subtotalPaisa: 120000n,
      weightGrams: 1200,
      minOrderRules: [rule({ thresholdPaisa: 100000n, maxSubsidyPaisa: 4000n })],
      productRules: [],
    });
    expect(quote.feeBeforeDiscountPaisa).toBe(10000n);
    expect(quote.subsidy?.amountPaisa).toBe(4000n);
    expect(quote.feePaisa).toBe(6000n);
    expect(quote.freeShippingApplied).toBe(false);
  });

  it("keeps the legacy per-zone free-above threshold working", () => {
    const quote = quotePublicDelivery({
      rate: { ...dhaka, freeAboveSubtotalPaisa: 200000n },
      subtotalPaisa: 200000n,
      weightGrams: 0,
      minOrderRules: [],
      productRules: [],
    });
    expect(quote.feePaisa).toBe(0n);
    expect(quote.freeShippingApplied).toBe(true);
    expect(quote.subsidy).toMatchObject({ source: "MIN_ORDER", ruleId: "legacy:DHAKA", amountPaisa: 7000n });
  });

  it("applies a product offer only when the item matches its target", () => {
    const productRule = rule({ id: "pr-1", kind: "PRODUCT", scope: "ELIGIBLE_SHARE", targets: [{ kind: "PRODUCT", targetId: "p1", mode: "INCLUDE" }] });
    const hit = quotePublicDelivery({
      rate: dhaka,
      subtotalPaisa: 100000n,
      weightGrams: 0,
      product: { productId: "p1" },
      minOrderRules: [],
      productRules: [productRule],
    });
    expect(hit.feePaisa).toBe(0n);
    expect(hit.subsidy).toMatchObject({ source: "PRODUCT", ruleId: "pr-1", amountPaisa: 7000n });
    const miss = quotePublicDelivery({
      rate: dhaka,
      subtotalPaisa: 100000n,
      weightGrams: 0,
      product: { productId: "p2" },
      minOrderRules: [],
      productRules: [productRule],
    });
    expect(miss.feePaisa).toBe(7000n);
    expect(miss.subsidy).toBeNull();
  });

  it("ignores a rule owned by a different seller", () => {
    const sellerRule = rule({ id: "sr-1", thresholdPaisa: 10000n, sellerId: "seller-a" });
    const otherSeller = quotePublicDelivery({
      rate: dhaka,
      subtotalPaisa: 50000n,
      weightGrams: 0,
      product: { sellerId: "seller-b" },
      minOrderRules: [sellerRule],
      productRules: [],
    });
    expect(otherSeller.feePaisa).toBe(7000n);
    const sameSeller = quotePublicDelivery({
      rate: dhaka,
      subtotalPaisa: 50000n,
      weightGrams: 0,
      product: { sellerId: "seller-a" },
      minOrderRules: [sellerRule],
      productRules: [],
    });
    expect(sameSeller.feePaisa).toBe(0n);
  });
});
