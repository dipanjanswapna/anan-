/**
 * Pure rules for determining whether a parent order is fully refunded.
 *
 * Used by the admin return/refund flow to decide when to release a
 * coupon/promotion and flip the parent order payment status to REFUNDED.
 * A parent order is fully refunded when every seller order is either
 * cancelled or has a refunded return request; the seller order being
 * refunded in this transaction counts as refunded.
 */

export interface SellerOrderRefundState {
  id: string;
  status: string;
  hasRefundedReturn: boolean;
}

export function isFullyRefunded(
  siblings: readonly SellerOrderRefundState[],
  refundedSellerOrderId: string,
): boolean {
  if (siblings.length === 0) return false;
  return siblings.every((row) => {
    if (row.id === refundedSellerOrderId) return true;
    if (row.status === "CANCELLED") return true;
    return row.hasRefundedReturn;
  });
}
