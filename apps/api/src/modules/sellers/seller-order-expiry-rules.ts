/**
 * Pure rules for the seller-order expiry worker.
 *
 * A seller order that is already paid must never be auto-cancelled and
 * restocked, because that would move money silently. The worker leaves such
 * orders pending for manual review instead.
 */

export function isPaidExpiryBlocked(paymentStatus: string | null | undefined): boolean {
  return paymentStatus === "PAID";
}

export function paidExpiryDedupeKey(sellerOrderId: string): string {
  return `seller-order-expiry-paid:${sellerOrderId}`;
}
