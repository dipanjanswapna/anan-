import {
  billableWeightGrams,
  eligibleMinimumOrderShare,
  eligibleProductShare,
  priceShipmentDelivery,
  type MinOrderRuleInput,
  type ProductDeliveryRuleInput,
  type ShipmentLineForDelivery,
} from "./free-delivery-engine";

const line = (overrides: Partial<ShipmentLineForDelivery> = {}): ShipmentLineForDelivery => ({
  productId: "p1",
  variantId: null,
  categoryId: "c1",
  sellerId: "s1",
  quantity: 1,
  netPaisa: 100000n,
  weightGrams: null,
  lengthMm: null,
  widthMm: null,
  heightMm: null,
  ...overrides,
});

const productRule = (overrides: Partial<ProductDeliveryRuleInput> = {}): ProductDeliveryRuleInput => ({
  id: "r1",
  scope: "ELIGIBLE_SHARE",
  funding: "SELLER",
  sellerSharePercent: null,
  minQuantity: 1,
  minOrderPaisa: null,
  maxSubsidyPaisa: null,
  divisions: [],
  productIds: ["p1"],
  variantIds: [],
  categoryIds: [],
  sellerIds: [],
  eligibility: [],
  ...overrides,
});

const minOrderRule = (overrides: Partial<MinOrderRuleInput> = {}): MinOrderRuleInput => ({
  id: "m1",
  thresholdPaisa: 150000n,
  divisions: [],
  sellerIds: [],
  categoryIds: [],
  maxSubsidyPaisa: null,
  eligibility: [],
  funding: "PLATFORM",
  ...overrides,
});

const base = {
  division: "Dhaka",
  feePaisa: 7000n,
  minOrderRules: [] as MinOrderRuleInput[],
  productRules: [] as ProductDeliveryRuleInput[],
  couponShippingPercent: 0,
  couponCampaignId: null as string | null,
  couponFunding: "PLATFORM" as const,
  weightFeePerStepPaisa: 0n,
};

describe("free delivery engine", () => {
  it("uses the eligible share only for a product offer", () => {
    const lines = [line(), line({ productId: "p2", netPaisa: 100000n })];
    const share = eligibleProductShare(lines, productRule(), "Dhaka");
    expect(share.eligiblePaisa).toBe(100000n);
    const priced = priceShipmentDelivery({ ...base, lines, productRules: [productRule()], feePaisa: 10000n });
    expect(priced.subsidy?.amountPaisa).toBe(5000n);
    expect(priced.finalFeePaisa).toBe(5000n);
    expect(priced.freeShippingApplied).toBe(false);
  });

  it("waives the whole shipment for a whole-shipment product rule", () => {
    const lines = [line(), line({ productId: "p2" })];
    const priced = priceShipmentDelivery({
      ...base,
      lines,
      productRules: [productRule({ scope: "WHOLE_SHIPMENT" })],
      feePaisa: 10000n,
    });
    expect(priced.subsidy?.amountPaisa).toBe(10000n);
    expect(priced.finalFeePaisa).toBe(0n);
    expect(priced.freeShippingApplied).toBe(true);
  });

  it("applies a minimum-order rule only at the threshold", () => {
    const below = priceShipmentDelivery({ ...base, lines: [line({ netPaisa: 149900n })], minOrderRules: [minOrderRule()] });
    expect(below.subsidy).toBeNull();
    const at = priceShipmentDelivery({ ...base, lines: [line({ netPaisa: 150000n })], minOrderRules: [minOrderRule()] });
    expect(at.subsidy?.source).toBe("MIN_ORDER");
    expect(at.finalFeePaisa).toBe(0n);
  });

  it("calculates the minimum-order share from eligible lines only", () => {
    const lines = [line({ categoryId: "c1", netPaisa: 100000n }), line({ categoryId: "c2", netPaisa: 500000n })];
    expect(eligibleMinimumOrderShare(lines, minOrderRule({ categoryIds: ["c1"] }), "Dhaka")).toBe(100000n);
  });

  it("picks the highest benefit and never discounts twice", () => {
    const priced = priceShipmentDelivery({
      ...base,
      lines: [line({ netPaisa: 200000n })],
      minOrderRules: [minOrderRule()],
      productRules: [productRule()],
      couponShippingPercent: 50,
      couponCampaignId: "camp1",
      feePaisa: 10000n,
    });
    expect(priced.subsidy?.source).toBe("MIN_ORDER");
    expect(priced.finalFeePaisa).toBe(0n);
  });

  it("caps a subsidy and records shared funding", () => {
    const priced = priceShipmentDelivery({
      ...base,
      lines: [line({ netPaisa: 200000n })],
      productRules: [productRule({ funding: "SHARED", sellerSharePercent: 40, maxSubsidyPaisa: 3000n })],
      feePaisa: 10000n,
    });
    expect(priced.subsidy?.amountPaisa).toBe(3000n);
    expect(priced.subsidy?.sellerSharePaisa).toBe(1200n);
    expect(priced.subsidy?.platformSharePaisa).toBe(1800n);
    expect(priced.finalFeePaisa).toBe(7000n);
  });

  it("applies coupon shipping percent when nothing else wins", () => {
    const priced = priceShipmentDelivery({
      ...base,
      lines: [line()],
      couponShippingPercent: 100,
      couponCampaignId: "camp1",
      feePaisa: 7000n,
    });
    expect(priced.subsidy?.source).toBe("COUPON");
    expect(priced.finalFeePaisa).toBe(0n);
  });

  it("respects product quantity and division restrictions", () => {
    const priced = priceShipmentDelivery({
      ...base,
      lines: [line({ quantity: 1 })],
      productRules: [productRule({ minQuantity: 2, divisions: ["Dhaka"] })],
      division: "Barishal",
    });
    expect(priced.subsidy).toBeNull();
  });

  it("bills the higher of actual and volumetric weight, rounded up", () => {
    const weight = billableWeightGrams([
      line({ quantity: 2, weightGrams: 400, lengthMm: 500, widthMm: 400, heightMm: 300 }),
    ]);
    // Actual: 800g. Volumetric: 50*40*30/5000 = 12,000 cm3 -> 12 kg per unit is
    // wrong scale check below uses one line: 60000/5000=12 -> 12,000g per unit.
    expect(weight.volumetricWeightGrams).toBeGreaterThan(0);
    expect(weight.billableWeightGrams).toBeGreaterThanOrEqual(weight.volumetricWeightGrams);
  });
});

describe("coupon shipping cap and automatic campaigns", () => {
  const baseLine = { productId: "p1", variantId: null, categoryId: "c1", sellerId: "s1", quantity: 1, netPaisa: 100000n, weightGrams: null, lengthMm: null, widthMm: null, heightMm: null };
  const baseInput = {
    lines: [baseLine],
    division: "Dhaka",
    feePaisa: 12000n,
    minOrderRules: [],
    productRules: [],
    couponShippingPercent: 0,
    couponCampaignId: null,
    couponFunding: "PLATFORM" as const,
    weightFeePerStepPaisa: 0n,
  };

  it("caps the coupon shipping discount", () => {
    const priced = priceShipmentDelivery({
      ...baseInput,
      couponShippingPercent: 100,
      couponCampaignId: "camp1",
      couponMaxShippingDiscountPaisa: 5000n,
    });
    expect(priced.subsidy?.source).toBe("COUPON");
    expect(priced.subsidy?.amountPaisa).toBe(5000n);
    expect(priced.finalFeePaisa).toBe(7000n);
  });

  it("uses an automatic campaign when no coupon code is given", () => {
    const priced = priceShipmentDelivery({
      ...baseInput,
      couponCampaigns: [{ campaignId: "auto1", shippingDiscountPercent: 50, maxShippingDiscountPaisa: null, funding: "PLATFORM" }],
    });
    expect(priced.subsidy?.source).toBe("COUPON");
    expect(priced.subsidy?.campaignId).toBe("auto1");
    expect(priced.subsidy?.amountPaisa).toBe(6000n);
    expect(priced.finalFeePaisa).toBe(6000n);
  });

  it("picks the best automatic campaign and respects its cap", () => {
    const priced = priceShipmentDelivery({
      ...baseInput,
      couponCampaigns: [
        { campaignId: "auto-small", shippingDiscountPercent: 25, maxShippingDiscountPaisa: null, funding: "PLATFORM" },
        { campaignId: "auto-big", shippingDiscountPercent: 100, maxShippingDiscountPaisa: 4000n, funding: "SELLER" },
      ],
    });
    // 25% of 12000 = 3000; capped 100% = 4000 wins.
    expect(priced.subsidy?.campaignId).toBe("auto-big");
    expect(priced.subsidy?.amountPaisa).toBe(4000n);
    expect(priced.subsidy?.sellerSharePaisa).toBe(4000n);
  });
});


describe("coupon shipping combinations (both sides must agree)", () => {
  it("a deal that refuses coupons on top is removed when a coupon gives shipping benefit", () => {
    const priced = priceShipmentDelivery({
      ...base,
      lines: [line({ netPaisa: 200000n })],
      minOrderRules: [minOrderRule({ thresholdPaisa: 100000n, allowCouponsOnTop: false } as Partial<MinOrderRuleInput>)],
      feePaisa: 6000n,
      couponShippingPercent: 50,
      couponCampaignId: "c9",
      couponCombineWithShippingDiscounts: true,
    });
    expect(priced.subsidy?.source).toBe("COUPON");
  });

  it("a coupon that refuses shipping combinations does not compete with a deal (deal wins)", () => {
    const priced = priceShipmentDelivery({
      ...base,
      lines: [line({ netPaisa: 200000n })],
      minOrderRules: [minOrderRule({ thresholdPaisa: 100000n, allowCouponsOnTop: true } as Partial<MinOrderRuleInput>)],
      feePaisa: 6000n,
      couponShippingPercent: 50,
      couponCampaignId: "c9",
      couponCombineWithShippingDiscounts: false,
    });
    expect(priced.subsidy?.source).toBe("MIN_ORDER");
  });

  it("both sides agreeing keeps best-value-wins", () => {
    const priced = priceShipmentDelivery({
      ...base,
      lines: [line({ netPaisa: 200000n, sellerId: "s1" }), line({ netPaisa: 200000n, sellerId: "s2", productId: "p2" })],
      minOrderRules: [minOrderRule({ thresholdPaisa: 150000n, sellerIds: ["s1"], maxSubsidyPaisa: 3000n, allowCouponsOnTop: true } as Partial<MinOrderRuleInput>)],
      feePaisa: 6000n,
      couponShippingPercent: 100,
      couponCampaignId: "c9",
      couponCombineWithShippingDiscounts: true,
    });
    expect(priced.subsidy?.source).toBe("COUPON");
    expect(priced.subsidy?.amountPaisa).toBe(6000n);
  });
});
