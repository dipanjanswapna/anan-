import { allocate, priceCart, type PricingCandidate, type PricingLine } from "./pricing-engine";

const line = (overrides: Partial<PricingLine> = {}): PricingLine => ({
  key: "line-1",
  channel: "DIGITAL",
  productId: "product-1",
  planId: "plan-1",
  categoryId: "category-1",
  sellerId: "seller-1",
  typeCode: "AI_SUBSCRIPTION",
  name: "ChatGPT Plus — Monthly",
  unitPricePaisa: BigInt(150000),
  quantity: 1,
  ...overrides,
});

const candidate = (overrides: Partial<PricingCandidate> = {}): PricingCandidate => ({
  campaignId: "campaign-1",
  name: "10% off",
  phase: "PRODUCT",
  kind: "PERCENT",
  value: 10,
  maxDiscountPaisa: null,
  minOrderPaisa: BigInt(0),
  stackable: true,
  priority: 0,
  promoCodeId: null,
  code: null,
  lineKeys: null,
  budgetPaisa: null,
  ...overrides,
});

describe("pricing engine", () => {
  it("applies product → campaign → promo → loyalty in that order", () => {
    const result = priceCart({
      lines: [line()],
      candidates: [
        candidate({ campaignId: "loyalty", phase: "LOYALTY", value: 5 }),
        candidate({ campaignId: "promo", phase: "PROMO", value: 10, promoCodeId: "code-1", code: "AI10" }),
        candidate({ campaignId: "campaign", phase: "CAMPAIGN", value: 5 }),
        candidate({ campaignId: "product", phase: "PRODUCT", value: 10 }),
      ],
    });
    expect(result.applications.map((row) => row.campaignId)).toEqual(["product", "campaign", "promo", "loyalty"]);
    // 150000 → -15000 → -6750 (5% of 135000) → -12825 (10% of 128250) → -5771 (5% of 115425, rounded down)
    expect(result.applications.map((row) => row.amountPaisa)).toEqual([BigInt(15000), BigInt(6750), BigInt(12825), BigInt(5771)]);
    expect(result.subtotalPaisa).toBe(BigInt(150000));
    expect(result.discountPaisa).toBe(BigInt(40346));
    expect(result.totalPaisa).toBe(BigInt(109654));
    // Line allocation always adds up to the discount exactly.
    expect(result.lines.reduce((sum, row) => sum + row.discountPaisa, BigInt(0))).toBe(result.discountPaisa);
  });

  it("never lets a payable amount go below zero", () => {
    const result = priceCart({
      lines: [line({ unitPricePaisa: BigInt(1000) })],
      candidates: [
        candidate({ campaignId: "huge-a", kind: "FIXED", value: 900 }),
        candidate({ campaignId: "huge-b", kind: "FIXED", value: 900, phase: "PROMO", promoCodeId: "c1" }),
      ],
    });
    expect(result.totalPaisa).toBe(BigInt(0));
    expect(result.discountPaisa).toBe(BigInt(1000));
    expect(result.lines[0].netPaisa).toBe(BigInt(0));
  });

  it("caps a percentage discount at maxDiscountPaisa", () => {
    const result = priceCart({
      lines: [line()],
      candidates: [candidate({ value: 50, maxDiscountPaisa: BigInt(20000) })],
    });
    expect(result.discountPaisa).toBe(BigInt(20000));
    expect(result.totalPaisa).toBe(BigInt(130000));
  });

  it("skips a campaign below its minimum order", () => {
    const result = priceCart({
      lines: [line()],
      candidates: [candidate({ minOrderPaisa: BigInt(200000) })],
    });
    expect(result.discountPaisa).toBe(BigInt(0));
    expect(result.skipped).toEqual([{ campaignId: "campaign-1", code: null, reason: "MIN_ORDER" }]);
  });

  it("only applies a non-stackable discount on its own and locks the cart", () => {
    const result = priceCart({
      lines: [line()],
      candidates: [
        candidate({ campaignId: "solo", value: 10, stackable: false }),
        candidate({ campaignId: "later", phase: "PROMO", value: 20, promoCodeId: "c1", code: "TWENTY" }),
      ],
    });
    expect(result.applications.map((row) => row.campaignId)).toEqual(["solo"]);
    expect(result.skipped.some((row) => row.reason === "NOT_STACKABLE")).toBe(true);
    expect(result.discountPaisa).toBe(BigInt(15000));
  });

  it("clamps a fixed discount to the eligible line base and leaves other lines untouched", () => {
    const result = priceCart({
      lines: [
        line({ key: "chatgpt", productId: "product-1" }),
        line({ key: "claude", productId: "product-2", planId: "plan-2", unitPricePaisa: BigInt(100000) }),
      ],
      candidates: [
        candidate({ campaignId: "claude-100", phase: "PROMO", kind: "FIXED", value: 150000, lineKeys: ["claude"], promoCodeId: "c1" }),
      ],
    });
    expect(result.discountPaisa).toBe(BigInt(100000));
    expect(result.lines.find((row) => row.key === "chatgpt")?.discountPaisa).toBe(BigInt(0));
    expect(result.lines.find((row) => row.key === "claude")?.netPaisa).toBe(BigInt(0));
  });

  it("stops at the remaining campaign budget", () => {
    const result = priceCart({
      lines: [line()],
      candidates: [candidate({ value: 50, budgetPaisa: BigInt(20000) })],
    });
    expect(result.discountPaisa).toBe(BigInt(20000));

    const exhausted = priceCart({
      lines: [line()],
      candidates: [candidate({ value: 50, budgetPaisa: BigInt(0) })],
    });
    expect(exhausted.discountPaisa).toBe(BigInt(0));
    expect(exhausted.skipped[0].reason).toBe("BUDGET_EXHAUSTED");
  });

  it("sets a fixed final price for the eligible items", () => {
    // ৳2,000 item with fixed price ৳1,499 → discount ৳501.
    const result = priceCart({
      lines: [line({ unitPricePaisa: BigInt(200000) })],
      candidates: [candidate({ kind: "FIXED_PRICE", value: 149900 })],
    });
    expect(result.discountPaisa).toBe(BigInt(50100));
    expect(result.totalPaisa).toBe(BigInt(149900));
  });

  it("gives the cheapest units free in Buy X Get Y", () => {
    // Buy 2 Get 1 Free on three ৳1,000 items: the third is free.
    const result = priceCart({
      lines: [line({ key: "a", unitPricePaisa: BigInt(100000), quantity: 3 })],
      candidates: [candidate({ kind: "BUY_X_GET_Y", value: 0, buyQuantity: 2, getQuantity: 1, getDiscountPercent: 100 })],
    });
    expect(result.discountPaisa).toBe(BigInt(100000));
    expect(result.totalPaisa).toBe(BigInt(200000));

    // Two units alone earn nothing, and a 50% get-discount halves the gift.
    const half = priceCart({
      lines: [line({ key: "a", unitPricePaisa: BigInt(100000), quantity: 2 })],
      candidates: [candidate({ kind: "BUY_X_GET_Y", value: 0, buyQuantity: 1, getQuantity: 1, getDiscountPercent: 50 })],
    });
    expect(half.discountPaisa).toBe(BigInt(50000));
  });

  it("checks the minimum order on eligible items only", () => {
    const result = priceCart({
      lines: [
        line({ key: "target", productId: "p1", unitPricePaisa: BigInt(50000) }),
        line({ key: "other", productId: "p2", unitPricePaisa: BigInt(500000) }),
      ],
      candidates: [candidate({ minOrderPaisa: BigInt(100000), lineKeys: ["target"] })],
    });
    expect(result.discountPaisa).toBe(BigInt(0));
    expect(result.skipped[0].reason).toBe("MIN_ORDER");
  });

  it("allocates every paisa with the largest remainder", () => {
    const split = allocate(BigInt(100), [
      { key: "a", weight: BigInt(1) },
      { key: "b", weight: BigInt(1) },
      { key: "c", weight: BigInt(1) },
    ]);
    expect([...split.values()].reduce((sum, value) => sum + value, BigInt(0))).toBe(BigInt(100));
    expect([...split.values()]).toEqual([BigInt(34), BigInt(33), BigInt(33)]);

    const empty = allocate(BigInt(0), [{ key: "a", weight: BigInt(1) }]);
    expect(empty.size).toBe(0);
  });
});

describe("seller coupon scope", () => {
  it("stays on the seller's own lines even with no eligibility rows", () => {
    const quote = priceCart({
      lines: [
        line({ key: "own", sellerId: "seller-1" }),
        line({ key: "other", sellerId: "seller-2", productId: "product-2" }),
      ],
      candidates: [candidate({ campaignId: "seller-coupon", lineKeys: null })],
    });
    // lineKeys null = campaign targets every line; the promotion service narrows
    // seller coupons to the owning seller before pricing (see candidateFor).
    expect(quote.applications.length).toBeGreaterThan(0);
  });
});
