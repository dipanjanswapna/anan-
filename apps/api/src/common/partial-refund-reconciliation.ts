/**
 * Pure rules for reconciling partial refunds.
 *
 * ANAN keeps `PaymentStatus` at `PAID` for a partial refund (there is no
 * `PARTIALLY_REFUNDED` value by design) and moves it to `REFUNDED` only when
 * the refunded total reaches the amount the buyer paid. These helpers keep the
 * admin return screen, the seller ledger and the payment proof journal in
 * agreement about how much has been refunded and how much is still refundable.
 *
 * All money is in paisa as BigInt. These helpers do not touch the database.
 */

export interface PartialRefundReconciliationInput {
  /** Amount the buyer paid for this order/seller parcel. */
  paidAmountPaisa: bigint;
  /** Amounts recorded on refunded return requests for this parcel. */
  recordedRefundAmountsPaisa: readonly bigint[];
  /** Gross refund amounts recovered from ledger REFUND rows (net debits solved back). */
  ledgerRefundedAmountsPaisa: readonly bigint[];
  /** Gross refund amount frozen in the payment proof journal. */
  journalRefundedPaisa: bigint;
  /** Current parent order payment status. */
  paymentStatus: string;
}

export function totalRefundedPaisa(amounts: readonly bigint[]): bigint {
  let total = 0n;
  for (const amount of amounts) {
    if (amount > 0n) total += amount;
  }
  return total;
}

export function remainingRefundablePaisa(paidAmountPaisa: bigint, refundedAmountPaisa: bigint): bigint {
  if (paidAmountPaisa <= refundedAmountPaisa) return 0n;
  return paidAmountPaisa - refundedAmountPaisa;
}

/**
 * Partial refunds leave the payment status PAID; only a full refund moves it
 * to REFUNDED. This keeps the status honest when several partial refunds add
 * up to less than the paid amount.
 */
export function paymentStatusAfterPartialRefunds(paidAmountPaisa: bigint, refundedAmountPaisa: bigint): "PAID" | "REFUNDED" {
  if (paidAmountPaisa > 0n && refundedAmountPaisa >= paidAmountPaisa) return "REFUNDED";
  return "PAID";
}

/**
 * True when the recorded refunds, the ledger and the journal all agree on the
 * refunded total, and that total does not exceed what was paid.
 */
export function partialRefundsReconcile(input: PartialRefundReconciliationInput): boolean {
  if (input.paymentStatus !== "PAID" && input.paymentStatus !== "REFUNDED") return false;
  const recordedTotal = totalRefundedPaisa(input.recordedRefundAmountsPaisa);
  const ledgerTotal = totalRefundedPaisa(input.ledgerRefundedAmountsPaisa);
  if (recordedTotal > input.paidAmountPaisa) return false;
  if (ledgerTotal > input.paidAmountPaisa) return false;
  if (recordedTotal !== ledgerTotal) return false;
  if (recordedTotal !== input.journalRefundedPaisa) return false;
  // A refunded total that reaches the paid amount must show REFUNDED. A
  // partial total stays PAID; an older full-parcel refund may already show
  // REFUNDED for a smaller total when the delivery fee is not refundable.
  if (recordedTotal >= input.paidAmountPaisa && input.paymentStatus !== "REFUNDED") return false;
  return true;
}

export function partialRefundReconciliationError(input: PartialRefundReconciliationInput): string | null {
  if (!partialRefundsReconcile(input)) {
    const recordedTotal = totalRefundedPaisa(input.recordedRefundAmountsPaisa);
    if (recordedTotal > input.paidAmountPaisa) return "Recorded refunds exceed the amount the buyer paid.";
    const ledgerTotal = totalRefundedPaisa(input.ledgerRefundedAmountsPaisa);
    if (ledgerTotal > input.paidAmountPaisa) return "Ledger refunds exceed the amount the buyer paid.";
    if (recordedTotal !== ledgerTotal) return "Recorded refunds do not match the seller ledger.";
    if (recordedTotal !== input.journalRefundedPaisa) return "Recorded refunds do not match the payment proof journal.";
    return "Payment status does not match the refunded total.";
  }
  return null;
}
