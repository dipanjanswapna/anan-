export type ReturnStatus =
  | "REQUESTED"
  | "UNDER_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "PICKUP_SCHEDULED"
  | "PICKED_UP"
  | "RETURNED"
  | "ITEM_RECEIVED"
  | "INSPECTED"
  | "REFUND_PROCESSING"
  | "REFUNDED"
  | "DISPUTED"
  | "CANCELLED";

/**
 * Allowed forward transitions for a return request. Terminal states
 * (REFUNDED, REJECTED, CANCELLED) cannot move. Disputes can be opened
 * from any non-terminal active state and resolved back to the prior state
 * only via an explicit admin action (handled by the service, not here).
 */
const ALLOWED: Record<ReturnStatus, ReturnStatus[]> = {
  REQUESTED: ["UNDER_REVIEW", "APPROVED", "REJECTED", "CANCELLED", "DISPUTED"],
  UNDER_REVIEW: ["APPROVED", "REJECTED", "CANCELLED", "DISPUTED"],
  APPROVED: ["PICKUP_SCHEDULED", "PICKED_UP", "RETURNED", "ITEM_RECEIVED", "REJECTED", "DISPUTED", "CANCELLED"],
  REJECTED: ["REQUESTED", "DISPUTED"],
  PICKUP_SCHEDULED: ["PICKED_UP", "RETURNED", "ITEM_RECEIVED", "CANCELLED", "DISPUTED"],
  PICKED_UP: ["RETURNED", "ITEM_RECEIVED", "DISPUTED"],
  RETURNED: ["INSPECTED", "REFUND_PROCESSING", "DISPUTED"],
  ITEM_RECEIVED: ["INSPECTED", "REFUND_PROCESSING", "DISPUTED"],
  INSPECTED: ["REFUND_PROCESSING", "APPROVED", "REJECTED", "DISPUTED"],
  REFUND_PROCESSING: ["REFUNDED", "DISPUTED"],
  REFUNDED: [],
  DISPUTED: ["UNDER_REVIEW", "APPROVED", "REJECTED", "REFUND_PROCESSING", "CANCELLED"],
  CANCELLED: [],
};

export function canTransitionReturnStatus(from: string, to: string): boolean {
  const allowed = ALLOWED[from as ReturnStatus];
  if (!allowed) return false;
  return allowed.includes(to as ReturnStatus);
}

export function isTerminalReturnStatus(status: string): boolean {
  return status === "REFUNDED" || status === "REJECTED" || status === "CANCELLED";
}

export function isReturnStatus(value: string): value is ReturnStatus {
  return Object.prototype.hasOwnProperty.call(ALLOWED, value);
}