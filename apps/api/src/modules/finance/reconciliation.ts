/** Daily reconciliation rules (pure): orders vs payments vs COD vs ledger. */
export type ReconMismatch = { code: string; orderId: string | null; sellerOrderId: string | null; expectedPaisa: string; actualPaisa: string; reasonEn: string; reasonBn: string };
export function reconcileOrder(input: {
  orderId: string; totalPaisa: bigint; paidPaisa: bigint; paymentStatus: string; paymentMethod: string;
  codExpectedPaisa: bigint | null; codRemittedPaisa: bigint | null;
  ledgerNetPaisa: bigint | null; expectedPayablePaisa: bigint | null;
  pointsBalance: number | null; pointsLedgerSum: number | null;
  couponUsageCount: number | null; couponRedemptionCount: number | null;
}): ReconMismatch[] {
  const out: ReconMismatch[] = [];
  const push = (code: string, expected: bigint, actual: bigint, en: string, bn: string) =>
    out.push({ code, orderId: input.orderId, sellerOrderId: null, expectedPaisa: expected.toString(), actualPaisa: actual.toString(), reasonEn: en, reasonBn: bn });
  if (input.paymentStatus === "PAID" && input.paidPaisa !== input.totalPaisa)
    push(input.paidPaisa > input.totalPaisa ? "OVERCHARGE" : "UNDERCHARGE", input.totalPaisa, input.paidPaisa,
      "Paid amount differs from order total. Overcharge auto-refunds the customer; undercharge becomes a seller adjustment (Admin never absorbs, customer is never silently re-charged).",
      "পরিশোধিত টাকা অর্ডারের মোটের সঙ্গে মিলছে না। বেশি নেওয়া হলে কাস্টমারকে ফেরত, কম হলে সেলারের অ্যাডজাস্টমেন্ট হবে।");
  if (input.codExpectedPaisa !== null && input.codRemittedPaisa !== null && input.codRemittedPaisa !== input.codExpectedPaisa)
    push("COD_MISMATCH", input.codExpectedPaisa, input.codRemittedPaisa,
      "Courier COD remittance differs from expected; that order's seller payout is held.",
      "কুরিয়ারের COD জমা প্রত্যাশিত অঙ্কের সঙ্গে মিলছে না; এই অর্ডারের সেলার পেআউট আটকে থাকবে।");
  if (input.ledgerNetPaisa !== null && input.expectedPayablePaisa !== null && input.ledgerNetPaisa !== input.expectedPayablePaisa)
    push("LEDGER_DRIFT", input.expectedPayablePaisa, input.ledgerNetPaisa,
      "Seller ledger net differs from the payable formula; correct with a reversal/adjustment entry, never by editing history.",
      "সেলার লেজার payable সূত্রের সঙ্গে মিলছে না; ইতিহাস না বদলে reversal/adjustment এন্ট্রি দিয়ে ঠিক করুন।");
  if (input.pointsBalance !== null && input.pointsLedgerSum !== null && input.pointsBalance !== input.pointsLedgerSum)
    push("POINTS_DRIFT", BigInt(input.pointsLedgerSum), BigInt(input.pointsBalance),
      "Loyalty balance differs from the points ledger sum.", "পয়েন্ট ব্যালান্স লেজারের যোগফলের সঙ্গে মিলছে না।");
  if (input.couponUsageCount !== null && input.couponRedemptionCount !== null && input.couponUsageCount !== input.couponRedemptionCount)
    push("COUPON_DRIFT", BigInt(input.couponRedemptionCount), BigInt(input.couponUsageCount),
      "Coupon usage counter differs from redemption rows.", "কুপন ব্যবহারের হিসাব redemption রেকর্ডের সঙ্গে মিলছে না।");
  return out;
}
