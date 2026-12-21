/**
 * Pure money rules for partial cancellation and item-wise returns.
 * Amounts are integer paisa. Never trust a client-computed refund.
 */

export type CancelMoneyLine = {
  lineTotalPaisa: bigint;
  discountPaisa: bigint;
};

export type CancelMoneyTarget = {
  items: ReadonlyArray<CancelMoneyLine>;
  deliveryFeePaisa: bigint;
};

export type OrderMoney = {
  subtotalPaisa: bigint;
  discountPaisa: bigint;
  deliveryFeePaisa: bigint;
  loyaltyDiscountPaisa: bigint;
};

/**
 * Re-price the order after cancelling selected seller sub-orders.
 * The formula mirrors checkout: total = subtotal - discount + delivery - loyaltyDiscount.
 * Values never go below zero.
 */
export function computePartialCancelTotals(current: OrderMoney, targets: ReadonlyArray<CancelMoneyTarget>) {
  const cancelledGross = targets.reduce((sum, target) => sum + target.items.reduce((lineSum, item) => lineSum + item.lineTotalPaisa, 0n), 0n);
  const cancelledDiscount = targets.reduce((sum, target) => sum + target.items.reduce((lineSum, item) => lineSum + item.discountPaisa, 0n), 0n);
  const cancelledDelivery = targets.reduce((sum, target) => sum + target.deliveryFeePaisa, 0n);
  const subtotalPaisa = current.subtotalPaisa - cancelledGross > 0n ? current.subtotalPaisa - cancelledGross : 0n;
  const discountPaisa = current.discountPaisa - cancelledDiscount > 0n ? current.discountPaisa - cancelledDiscount : 0n;
  const deliveryFeePaisa = current.deliveryFeePaisa - cancelledDelivery > 0n ? current.deliveryFeePaisa - cancelledDelivery : 0n;
  const rawTotal = subtotalPaisa - discountPaisa + deliveryFeePaisa - current.loyaltyDiscountPaisa;
  return {
    subtotalPaisa,
    discountPaisa,
    deliveryFeePaisa,
    totalPaisa: rawTotal > 0n ? rawTotal : 0n,
  };
}

/**
 * Refund for a returned quantity of one order line, based on what the buyer
 * paid for that line (line total minus line discount), rounded down.
 */
export function computeReturnLineRefund(
  line: { lineTotalPaisa: bigint; discountPaisa: bigint; quantity: number },
  quantity: number,
): bigint {
  if (!Number.isInteger(quantity) || quantity <= 0 || quantity > line.quantity) {
    throw new RangeError("Return quantity must be between 1 and the ordered quantity.");
  }
  const paidPerUnit = line.lineTotalPaisa - line.discountPaisa;
  if (paidPerUnit <= 0n) return 0n;
  return (paidPerUnit * BigInt(quantity)) / BigInt(line.quantity);
}
