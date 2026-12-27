/**
 * Pure helper for deriving a parent `Order.status` from its child
 * `SellerOrder` statuses. Centralising this rule keeps the delivery,
 * seller and customer paths from drifting apart.
 *
 * The helper returns a status only; callers are responsible for their own
 * payment-status and audit side effects.
 */
export function aggregateParentOrderStatus(sellerStatuses: readonly string[]): string {
  if (!sellerStatuses.length) return "PENDING_SELLER_ACCEPTANCE";
  if (sellerStatuses.every((status) => status === "DELIVERED")) return "DELIVERED";
  if (sellerStatuses.every((status) => status === "CANCELLED" || status === "REJECTED")) return "CANCELLED";
  if (sellerStatuses.some((status) => status === "SHIPPED" || status === "DELIVERED")) return "SHIPPED";
  if (sellerStatuses.some((status) => status === "PROCESSING" || status === "ACCEPTED")) return "PROCESSING";
  return "PENDING_SELLER_ACCEPTANCE";
}
