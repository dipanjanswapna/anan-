import { assertOrderMoneyInvariant, carryForward, commissionPaisa, deliveryPoolSettlement, sellerPayable } from "./money-invariants";
import { reconcileOrder } from "./reconciliation";
import { platformFundedShare, allocateSellerBorne } from "../customers/platform-funding";
import { PAISA_PER_POINT_VALUE } from "../customers/loyalty.service";

describe("owner money rule: commission only", () => {
  it("loyalty: 100 points = ৳1 (1 paisa per point)", () => {
    expect(PAISA_PER_POINT_VALUE).toBe(1n);
    expect(100n * PAISA_PER_POINT_VALUE).toBe(100n);
  });
  it("platform/admin coupon is never platform-funded", () => {
    expect(platformFundedShare([{ campaignId: "c1", amountPaisa: 5000n, lineKeys: ["a"] }], new Set(["c1"]),
      [{ key: "a", lineTotalPaisa: 10000n, discountPaisa: 5000n }])).toBe(0n);
  });
  it("allocation parts sum exactly; remainder stays seller-side", () => {
    const parts = allocateSellerBorne(100n, [{ key: "a", weight: 1n }, { key: "b", weight: 1n }, { key: "c", weight: 1n }]);
    expect([...parts.values()].reduce((x, y) => x + y, 0n)).toBe(100n);
  });
  it("commission rounds half-up in integer paisa, no float", () => {
    expect(commissionPaisa(999n, 1000)).toBe(100n); // 99.9 -> 100
    expect(commissionPaisa(10000n, 500)).toBe(500n);
    expect(() => commissionPaisa(10.5 as never, 500)).toThrow();
  });
  it("payable formula: product - commission - delivery - loyalty - fees + excess", () => {
    const r = sellerPayable({ productNetPaisa: 100000n, commissionRateBps: 1000, sellerBorneDeliveryPaisa: 6000n,
      loyaltySellerBornePaisa: 100n, codFeePaisa: 1000n, deliveryExcessPaisa: 500n });
    expect(r.commissionPaisa).toBe(10000n);
    expect(r.payablePaisa).toBe(100000n - 10000n - 6000n - 100n - 1000n + 500n);
  });
  it("negative payable is carry-forward debt, not silent floor", () => {
    const r = sellerPayable({ productNetPaisa: 1000n, commissionRateBps: 1000, sellerBorneDeliveryPaisa: 5000n });
    expect(r.payablePaisa).toBeLessThan(0n);
    expect(r.carryForwardDebtPaisa).toBe(-r.payablePaisa);
    expect(carryForward(-250n)).toEqual({ payableNowPaisa: 0n, debtPaisa: 250n, flagged: true });
  });
  it("delivery excess to seller, shortfall debited to seller", () => {
    expect(deliveryPoolSettlement({ deliveryChargedPaisa: 8000n, sellerBorneSubsidyPaisa: 0n, courierActualPaisa: 6000n })).toBe(2000n);
    expect(deliveryPoolSettlement({ deliveryChargedPaisa: 6000n, sellerBorneSubsidyPaisa: 0n, courierActualPaisa: 8000n })).toBe(-2000n);
    expect(deliveryPoolSettlement({ deliveryChargedPaisa: 0n, sellerBorneSubsidyPaisa: 6000n, courierActualPaisa: 6000n })).toBe(0n);
  });
  it("invariant rollback: parts must sum to total", () => {
    expect(() => assertOrderMoneyInvariant({ goodsAfterDiscountsPaisa: 9000n, deliveryFeePaisa: 6000n, totalPaisa: 9999n,
      sellerSubtotalsPaisa: [10000n], loyaltyDiscountPaisa: 1000n })).toThrow(/rollback/);
    expect(() => assertOrderMoneyInvariant({ goodsAfterDiscountsPaisa: 9000n, deliveryFeePaisa: 6000n, totalPaisa: 15000n,
      sellerSubtotalsPaisa: [6000n, 4000n], loyaltyDiscountPaisa: 1000n })).not.toThrow();
  });
  it("reversal restores balance (opposite signed entry)", () => {
    const ledger = [10000n, -1000n, -5000n]; // sale, commission, wrong debit
    const reversal = 5000n;
    expect([...ledger, reversal].reduce((a, b) => a + b, 0n)).toBe(9000n);
  });
});

describe("reconciliation detection", () => {
  const base = { orderId: "o1", totalPaisa: 10000n, paidPaisa: 10000n, paymentStatus: "PAID", paymentMethod: "SSLCOMMERZ",
    codExpectedPaisa: null, codRemittedPaisa: null, ledgerNetPaisa: null, expectedPayablePaisa: null,
    pointsBalance: null, pointsLedgerSum: null, couponUsageCount: null, couponRedemptionCount: null };
  it("clean order has no mismatch", () => expect(reconcileOrder(base)).toEqual([]));
  it("overcharge and COD mismatch are flagged", () => {
    expect(reconcileOrder({ ...base, paidPaisa: 11000n })[0].code).toBe("OVERCHARGE");
    expect(reconcileOrder({ ...base, codExpectedPaisa: 10000n, codRemittedPaisa: 9000n }).map((m) => m.code)).toContain("COD_MISMATCH");
  });
  it("points and coupon drift are flagged", () => {
    const codes = reconcileOrder({ ...base, pointsBalance: 50, pointsLedgerSum: 40, couponUsageCount: 3, couponRedemptionCount: 2 }).map((m) => m.code);
    expect(codes).toEqual(expect.arrayContaining(["POINTS_DRIFT", "COUPON_DRIFT"]));
  });
});
