/**
 * Returns money/window rules. Admin window default 7 days (env
 * RETURN_REQUEST_WINDOW_DAYS, changeable without code). Seller policy may
 * extend within admin bounds, never shorten below the admin window.
 * Money: seller bears return delivery + refund; commission is reversed on
 * the refunded amount only; points/coupon reversal handled by loyalty/
 * promotions ledgers. Admin takes commission only (net of reversals).
 */
export function returnWindowDays(envValue?: string): number {
  const n = Number(envValue ?? 7);
  return Number.isInteger(n) && n >= 1 && n <= 90 ? n : 7;
}
export function returnDeadline(deliveredAt: Date, windowDays: number): Date {
  return new Date(deliveredAt.getTime() + windowDays * 24 * 3600_000);
}
export function withinReturnWindow(deliveredAt: Date, windowDays: number, now: Date): boolean {
  return now <= returnDeadline(deliveredAt, windowDays);
}
export const SELLER_FAULT_REASONS = ["DAMAGED", "WRONG_ITEM", "MISSING_PARTS"] as const;
export function autoApproveReturn(reason: string): boolean {
  return (SELLER_FAULT_REASONS as readonly string[]).includes(reason);
}
/** Refund math for a (partial) return: commission reversed pro-rata. */
export function returnRefundMath(input: {
  refundPaisa: bigint; commissionRateBps: number; returnDeliveryPaisa?: bigint;
}): { customerRefundPaisa: bigint; commissionReversedPaisa: bigint; sellerDebitPaisa: bigint } {
  const commissionReversed = input.refundPaisa > 0n && input.commissionRateBps > 0
    ? (input.refundPaisa * BigInt(input.commissionRateBps) + 5000n) / 10000n : 0n;
  const sellerDebit = input.refundPaisa - commissionReversed + (input.returnDeliveryPaisa ?? 0n);
  return { customerRefundPaisa: input.refundPaisa, commissionReversedPaisa: commissionReversed, sellerDebitPaisa: sellerDebit };
}
