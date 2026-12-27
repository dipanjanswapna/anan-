/**
 * Pure rules for the COD parent-order payment transition.
 *
 * Cash on delivery is collected at the door. Once every seller order of a
 * COD parent order is delivered, the buyer has paid, so the parent order
 * must not stay "unpaid". Non-COD orders keep their own payment flow.
 */

export function shouldMarkCodParentPaid(
  paymentMethod: string | null | undefined,
  allDelivered: boolean,
): boolean {
  return allDelivered && paymentMethod === "CASH_ON_DELIVERY";
}
