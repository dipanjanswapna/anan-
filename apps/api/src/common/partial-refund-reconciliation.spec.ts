import {
  partialRefundReconciliationError,
  partialRefundsReconcile,
  paymentStatusAfterPartialRefunds,
  remainingRefundablePaisa,
  totalRefundedPaisa,
} from "./partial-refund-reconciliation";

describe("totalRefundedPaisa", () => {
  it("sums positive refund amounts", () => {
    expect(totalRefundedPaisa([100n, 200n])).toBe(300n);
  });
  it("ignores non-positive amounts", () => {
    expect(totalRefundedPaisa([-5n, 0n])).toBe(0n);
  });
});

describe("remainingRefundablePaisa", () => {
  it("returns the unpaid remainder", () => {
    expect(remainingRefundablePaisa(1000n, 300n)).toBe(700n);
  });
  it("floors at zero", () => {
    expect(remainingRefundablePaisa(100n, 300n)).toBe(0n);
  });
});

describe("paymentStatusAfterPartialRefunds", () => {
  it("stays PAID for a partial refund", () => {
    expect(paymentStatusAfterPartialRefunds(1000n, 300n)).toBe("PAID");
  });
  it("becomes REFUNDED when the total is reached", () => {
    expect(paymentStatusAfterPartialRefunds(1000n, 1000n)).toBe("REFUNDED");
  });
});

describe("partialRefundsReconcile", () => {
  it("returns true when recorded, ledger and journal agree", () => {
    expect(
      partialRefundsReconcile({
        paidAmountPaisa: 1000n,
        recordedRefundAmountsPaisa: [300n],
        ledgerRefundedAmountsPaisa: [300n],
        journalRefundedPaisa: 300n,
        paymentStatus: "PAID",
      }),
    ).toBe(true);
  });

  it("returns false when recorded and ledger disagree", () => {
    expect(
      partialRefundsReconcile({
        paidAmountPaisa: 1000n,
        recordedRefundAmountsPaisa: [300n],
        ledgerRefundedAmountsPaisa: [250n],
        journalRefundedPaisa: 300n,
        paymentStatus: "PAID",
      }),
    ).toBe(false);
  });

  it("returns false when refunds exceed the paid amount", () => {
    expect(
      partialRefundsReconcile({
        paidAmountPaisa: 1000n,
        recordedRefundAmountsPaisa: [1200n],
        ledgerRefundedAmountsPaisa: [1200n],
        journalRefundedPaisa: 1200n,
        paymentStatus: "PAID",
      }),
    ).toBe(false);
  });

  it("returns false when journal disagrees", () => {
    expect(
      partialRefundsReconcile({
        paidAmountPaisa: 1000n,
        recordedRefundAmountsPaisa: [300n],
        ledgerRefundedAmountsPaisa: [300n],
        journalRefundedPaisa: 290n,
        paymentStatus: "PAID",
      }),
    ).toBe(false);
  });

  it("returns false when a full refund is still marked PAID", () => {
    expect(
      partialRefundsReconcile({
        paidAmountPaisa: 1000n,
        recordedRefundAmountsPaisa: [1000n],
        ledgerRefundedAmountsPaisa: [1000n],
        journalRefundedPaisa: 1000n,
        paymentStatus: "PAID",
      }),
    ).toBe(false);
  });
});

describe("partialRefundReconciliationError", () => {
  it("returns null when reconciled", () => {
    expect(
      partialRefundReconciliationError({
        paidAmountPaisa: 1000n,
        recordedRefundAmountsPaisa: [300n],
        ledgerRefundedAmountsPaisa: [300n],
        journalRefundedPaisa: 300n,
        paymentStatus: "PAID",
      }),
    ).toBeNull();
  });

  it("names the disagreement", () => {
    expect(
      partialRefundReconciliationError({
        paidAmountPaisa: 1000n,
        recordedRefundAmountsPaisa: [300n],
        ledgerRefundedAmountsPaisa: [250n],
        journalRefundedPaisa: 300n,
        paymentStatus: "PAID",
      }),
    ).toBe("Recorded refunds do not match the seller ledger.");
  });
});
