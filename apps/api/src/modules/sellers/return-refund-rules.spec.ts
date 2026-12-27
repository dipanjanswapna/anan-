import { computeRefundCap, refundCapExceeded, returnedMerchandisePaisa } from "./return-refund-rules";

describe("returnedMerchandisePaisa", () => {
  it("sums quantity * unit price", () => {
    expect(returnedMerchandisePaisa([{ quantity: 2, unitPricePaisa: 100n }, { quantity: 1, unitPricePaisa: 50n }])).toBe(250n);
  });
  it("ignores non-positive quantities", () => {
    expect(returnedMerchandisePaisa([{ quantity: 0, unitPricePaisa: 100n }])).toBe(0n);
  });
});

describe("computeRefundCap", () => {
  it("falls back to whole parcel when no lines are supplied", () => {
    const r = computeRefundCap({
      returnedLines: [],
      parcelSubtotalPaisa: 1000n,
      platformFundedDiscountPaisa: 100n,
      deliveryFeePaisa: 50n,
      alreadyRefundedPaisa: 0n,
    });
    expect(r).toEqual({ capPaisa: 1150n, isFullParcel: true });
  });

  it("caps at returned merchandise for a partial item return", () => {
    const r = computeRefundCap({
      returnedLines: [{ quantity: 1, unitPricePaisa: 300n }],
      parcelSubtotalPaisa: 1000n,
      platformFundedDiscountPaisa: 100n,
      deliveryFeePaisa: 50n,
      alreadyRefundedPaisa: 0n,
    });
    // returned 300/1000 of subtotal -> 30 discount share, no delivery fee
    expect(r.capPaisa).toBe(330n);
    expect(r.isFullParcel).toBe(false);
  });

  it("includes delivery fee when the whole parcel is returned", () => {
    const r = computeRefundCap({
      returnedLines: [{ quantity: 10, unitPricePaisa: 100n }],
      parcelSubtotalPaisa: 1000n,
      platformFundedDiscountPaisa: 100n,
      deliveryFeePaisa: 50n,
      alreadyRefundedPaisa: 0n,
    });
    expect(r.capPaisa).toBe(1150n);
    expect(r.isFullParcel).toBe(true);
  });

  it("scales platform discount proportionally", () => {
    const r = computeRefundCap({
      returnedLines: [{ quantity: 5, unitPricePaisa: 100n }],
      parcelSubtotalPaisa: 1000n,
      platformFundedDiscountPaisa: 200n,
      deliveryFeePaisa: 0n,
      alreadyRefundedPaisa: 0n,
    });
    expect(r.capPaisa).toBe(500n + 100n);
  });
});

describe("refundCapExceeded", () => {
  it("returns true when amount exceeds remaining cap", () => {
    expect(refundCapExceeded(500n, 400n, 0n)).toBe(true);
  });
  it("returns false when amount fits", () => {
    expect(refundCapExceeded(300n, 400n, 0n)).toBe(false);
  });
  it("accounts for already refunded", () => {
    expect(refundCapExceeded(200n, 400n, 300n)).toBe(true);
    expect(refundCapExceeded(50n, 400n, 300n)).toBe(false);
  });
});
