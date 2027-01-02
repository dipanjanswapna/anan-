/**
 * OWNER MONEY RULE (2027-01-03) + money-error prevention.
 * Admin/ANAN takes COMMISSION ONLY. Every other amount is the seller's:
 * delivery shortfall AND excess, free-delivery subsidy, coupon discount
 * (incl. admin platform coupons allocated to the order's sellers), loyalty
 * redemption, COD fee, gateway fee, return delivery and refunds.
 *
 * All money is integer paisa (bigint). No float ever touches money.
 * Rounding: commission rounds half-up to the nearest paisa; multi-seller
 * allocations use largest-remainder so parts sum exactly to the total, and
 * any single paisa remainder lands on the seller side deterministically
 * (earliest seller in allocation order) — never on Admin.
 *
 * Seller payable = product(net of seller-borne discounts)
 *   − commission − seller-borne delivery − loyalty redemption
 *   − COD/gateway fees ± delivery excess/shortfall − refunds.
 * A negative payable is NOT floored silently: it is carry-forward debt that
 * offsets the seller's next earnings and is flagged in finance summaries.
 */
export function assertPaisa(name: string, value: bigint): void {
  if (typeof value !== "bigint") throw new Error(`Money invariant: ${name} must be integer paisa (bigint), got ${typeof value}`);
}
export function commissionPaisa(basePaisa: bigint, rateBps: number): bigint {
  assertPaisa("commissionBase", basePaisa);
  if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10000) throw new Error("Money invariant: commission rate bps out of range");
  if (basePaisa <= 0n || rateBps === 0) return 0n;
  return (basePaisa * BigInt(rateBps) + 5000n) / 10000n; // half-up
}
export type PayableInput = {
  productNetPaisa: bigint; commissionRateBps: number; sellerBorneDeliveryPaisa?: bigint;
  loyaltySellerBornePaisa?: bigint; codFeePaisa?: bigint; gatewayFeePaisa?: bigint;
  deliveryExcessPaisa?: bigint; refundsPaisa?: bigint; otherAdjustmentsPaisa?: bigint;
};
export function sellerPayable(input: PayableInput): { commissionPaisa: bigint; payablePaisa: bigint; carryForwardDebtPaisa: bigint } {
  const commission = commissionPaisa(input.productNetPaisa, input.commissionRateBps);
  const payable = input.productNetPaisa - commission
    - (input.sellerBorneDeliveryPaisa ?? 0n) - (input.loyaltySellerBornePaisa ?? 0n)
    - (input.codFeePaisa ?? 0n) - (input.gatewayFeePaisa ?? 0n)
    + (input.deliveryExcessPaisa ?? 0n) - (input.refundsPaisa ?? 0n)
    + (input.otherAdjustmentsPaisa ?? 0n);
  return { commissionPaisa: commission, payablePaisa: payable, carryForwardDebtPaisa: payable < 0n ? -payable : 0n };
}
/** Pre-commit invariant: parts must sum to the customer total exactly. */
export function assertOrderMoneyInvariant(input: {
  goodsAfterDiscountsPaisa: bigint; deliveryFeePaisa: bigint; totalPaisa: bigint;
  sellerSubtotalsPaisa: bigint[]; loyaltyDiscountPaisa: bigint;
}): void {
  for (const [k, v] of Object.entries(input)) if (typeof v === "bigint") assertPaisa(k, v);
  if (input.goodsAfterDiscountsPaisa < 0n || input.deliveryFeePaisa < 0n || input.totalPaisa < 0n)
    throw new Error("Money invariant: negative order money part");
  if (input.totalPaisa !== input.goodsAfterDiscountsPaisa + input.deliveryFeePaisa)
    throw new Error("Money invariant: total != goods + delivery (rollback)");
  const sellerSum = input.sellerSubtotalsPaisa.reduce((a, b) => a + b, 0n);
  if (sellerSum - input.loyaltyDiscountPaisa !== input.goodsAfterDiscountsPaisa)
    throw new Error("Money invariant: seller subtotals - loyalty != goods after discounts (rollback)");
}
/** Delivery pool settlement: excess to seller, shortfall debited to seller. */
export function deliveryPoolSettlement(input: { deliveryChargedPaisa: bigint; sellerBorneSubsidyPaisa: bigint; courierActualPaisa: bigint }): bigint {
  return input.deliveryChargedPaisa + input.sellerBorneSubsidyPaisa - input.courierActualPaisa;
}
export function carryForward(balancePaisa: bigint): { payableNowPaisa: bigint; debtPaisa: bigint; flagged: boolean } {
  return balancePaisa < 0n
    ? { payableNowPaisa: 0n, debtPaisa: -balancePaisa, flagged: true }
    : { payableNowPaisa: balancePaisa, debtPaisa: 0n, flagged: false };
}
