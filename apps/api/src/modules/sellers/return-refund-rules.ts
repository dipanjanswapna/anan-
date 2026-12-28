/**
 * Pure rules for computing the maximum refundable amount for a return.
 *
 * The cap must follow what was actually returned, not the whole parcel, so
 * a partial item-level return cannot be refunded for more than the returned
 * merchandise (plus its share of platform-funded discount and, when the whole
 * parcel is returned, the delivery fee). Legacy returns with no item lines
 * fall back to the whole-parcel cap.
 *
 * All money is in paisa as BigInt. These helpers do not touch the database.
 */

export interface RefundCapLine {
  quantity: number;
  unitPricePaisa: bigint;
}

export interface RefundCapInput {
  /** Returned item lines with the unit price snapshotted on the order line. */
  returnedLines: readonly RefundCapLine[];
  /** Full seller-order subtotal in paisa (sum of all line totals). */
  parcelSubtotalPaisa: bigint;
  /** Platform-funded discount share for the whole parcel. */
  platformFundedDiscountPaisa: bigint;
  /** Delivery fee charged for the whole parcel. */
  deliveryFeePaisa: bigint;
  /** Sum of refunds already recorded for this seller order (excluding this one). */
  alreadyRefundedPaisa: bigint;
  /** Admin policy: who pays return delivery. CUSTOMER = delivery fee not refundable. */
  deliveryPayer?: string;
}

export interface RefundCapResult {
  /** Maximum amount (paisa) that may be refunded for this return. */
  capPaisa: bigint;
  /** True when the returned lines cover the whole parcel. */
  isFullParcel: boolean;
}

export function returnedMerchandisePaisa(lines: readonly RefundCapLine[]): bigint {
  let total = 0n;
  for (const line of lines) {
    if (line.quantity > 0) total += BigInt(line.quantity) * line.unitPricePaisa;
  }
  return total;
}

export function computeRefundCap(input: RefundCapInput): RefundCapResult {
  const {
    returnedLines,
    parcelSubtotalPaisa,
    platformFundedDiscountPaisa,
    deliveryFeePaisa,
    alreadyRefundedPaisa: _alreadyRefunded,
  } = input;
  void _alreadyRefunded;

  const hasLines = returnedLines.length > 0;
  // Legacy / full-parcel fallback: no item lines means the whole parcel.
  if (!hasLines) {
    const cap = parcelSubtotalPaisa + platformFundedDiscountPaisa + (input.deliveryPayer === "CUSTOMER" ? 0n : deliveryFeePaisa);
    return { capPaisa: cap, isFullParcel: true };
  }

  const returnedMerch = returnedMerchandisePaisa(returnedLines);
  // Full parcel when the returned merchandise equals the parcel subtotal.
  const isFullParcel =
    parcelSubtotalPaisa > 0n && returnedMerch === parcelSubtotalPaisa;

  // Platform-funded discount share proportional to the returned merchandise.
  let discountShare = 0n;
  if (parcelSubtotalPaisa > 0n && platformFundedDiscountPaisa > 0n) {
    discountShare = (platformFundedDiscountPaisa * returnedMerch) / parcelSubtotalPaisa;
  }

  // Delivery fee is refundable only when the whole parcel is returned.
  const deliveryShare = isFullParcel && input.deliveryPayer !== "CUSTOMER" ? deliveryFeePaisa : 0n;

  const cap = returnedMerch + discountShare + deliveryShare;
  return { capPaisa: cap, isFullParcel };
}

export function refundCapExceeded(
  amount: bigint,
  cap: bigint,
  alreadyRefunded: bigint,
): boolean {
  return amount > cap - alreadyRefunded;
}
