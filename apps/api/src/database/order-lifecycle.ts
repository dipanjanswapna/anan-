import type { Prisma } from "@prisma/client";

/**
 * Central parent-order status aggregator.
 *
 * A parent Order never gets its status from one seller action. It is derived
 * from the current status of every SellerOrder under it, so a delivered parcel
 * plus a cancelled parcel can never read as "PROCESSING".
 *
 * Rules:
 * - Any seller still waiting for acceptance => null (leave the parent as is).
 * - All seller orders rejected/cancelled => CANCELLED.
 * - All seller orders delivered => DELIVERED.
 * - Every seller order is delivered or closed, with at least one delivered
 *   => PARTIALLY_COMPLETED.
 * - Anything shipped/delivered mixed with open or closed parcels:
 *   - every open parcel shipped and none delivered => SHIPPED
 *   - otherwise => PARTIALLY_SHIPPED.
 * - Everything else (accepted / processing) => PROCESSING.
 */
export type SellerOrderLifecycleStatus =
  | "AWAITING_ADMIN_CONFIRMATION"
  | "PENDING_ACCEPTANCE"
  | "ACCEPTED"
  | "REJECTED"
  | "PROCESSING"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED";

export type ParentOrderLifecycleStatus =
  | "PENDING_ADMIN_CONFIRMATION"
  | "PENDING_SELLER_ACCEPTANCE"
  | "PROCESSING"
  | "PARTIALLY_SHIPPED"
  | "SHIPPED"
  | "PARTIALLY_COMPLETED"
  | "DELIVERED"
  | "CANCELLED";

const WAITING = new Set<string>(["AWAITING_ADMIN_CONFIRMATION", "PENDING_ACCEPTANCE"]);
const CLOSED = new Set<string>(["REJECTED", "CANCELLED"]);

export function aggregateParentOrderStatus(statuses: readonly string[]): ParentOrderLifecycleStatus | null {
  if (!statuses.length) return null;
  if (statuses.some((status) => WAITING.has(status))) return null;
  if (statuses.every((status) => CLOSED.has(status))) return "CANCELLED";
  if (statuses.every((status) => status === "DELIVERED")) return "DELIVERED";

  const live = statuses.filter((status) => !CLOSED.has(status));
  if (live.length > 0 && live.every((status) => status === "DELIVERED")) return "PARTIALLY_COMPLETED";

  const hasShipped = live.some((status) => status === "SHIPPED" || status === "DELIVERED");
  if (hasShipped) {
    if (live.every((status) => status === "SHIPPED")) return "SHIPPED";
    return "PARTIALLY_SHIPPED";
  }
  return "PROCESSING";
}

/**
 * Recompute and store the parent Order status from its SellerOrders.
 * Call inside the same transaction that changed a SellerOrder status.
 *
 * COD payment is marked PAID only when the caller confirms the cash was
 * actually collected for every delivered parcel (verified delivery path).
 */
export async function syncParentOrderStatus(
  tx: Prisma.TransactionClient,
  orderId: string,
  options: { codPaid?: boolean } = {},
): Promise<ParentOrderLifecycleStatus | null> {
  const [siblings, order] = await Promise.all([
    tx.sellerOrder.findMany({ where: { orderId }, select: { status: true } }),
    tx.order.findUnique({ where: { id: orderId }, select: { status: true, paymentMethod: true, paymentStatus: true } }),
  ]);
  if (!order) return null;
  const statuses = siblings.map((row) => row.status as string);
  const next = aggregateParentOrderStatus(statuses);
  if (!next) return null;

  const data: { status?: ParentOrderLifecycleStatus; paymentStatus?: "PAID" } = {};
  if (order.status !== next) data.status = next;
  const allDelivered = statuses.length > 0 && statuses.every((status) => status === "DELIVERED");
  if (
    options.codPaid &&
    allDelivered &&
    order.paymentMethod === "CASH_ON_DELIVERY" &&
    order.paymentStatus !== "PAID" &&
    order.paymentStatus !== "REFUNDED"
  ) {
    data.paymentStatus = "PAID";
  }
  if (Object.keys(data).length > 0) {
    await tx.order.update({ where: { id: orderId }, data });
  }
  return next;
}
