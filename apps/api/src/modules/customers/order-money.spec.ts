import { computeItemCancelLine, computePartialCancelTotals, computeReturnLineRefund, reduceSellerOrderMoney } from "./order-money";

describe("computePartialCancelTotals", () => {
  const order = { subtotalPaisa: 100000n, discountPaisa: 10000n, deliveryFeePaisa: 6000n, loyaltyDiscountPaisa: 2000n };

  it("removes the cancelled seller lines, their discounts and their delivery fee", () => {
    const result = computePartialCancelTotals(order, [
      { items: [{ lineTotalPaisa: 30000n, discountPaisa: 3000n }], deliveryFeePaisa: 2000n },
    ]);
    expect(result).toEqual({ subtotalPaisa: 70000n, discountPaisa: 7000n, deliveryFeePaisa: 4000n, totalPaisa: 65000n });
  });

  it("handles several cancelled seller orders and clamps at zero", () => {
    const result = computePartialCancelTotals(
      { subtotalPaisa: 50000n, discountPaisa: 0n, deliveryFeePaisa: 1000n, loyaltyDiscountPaisa: 0n },
      [{ items: [{ lineTotalPaisa: 60000n, discountPaisa: 5n }], deliveryFeePaisa: 5000n }],
    );
    expect(result).toEqual({ subtotalPaisa: 0n, discountPaisa: 0n, deliveryFeePaisa: 0n, totalPaisa: 0n });
  });
});

describe("computeItemCancelLine", () => {
  const line = { quantity: 3, lineTotalPaisa: 30000n, discountPaisa: 3000n };

  it("pro-rates the cancelled units and keeps the remainder on the line", () => {
    expect(computeItemCancelLine(line, 2)).toEqual({
      cancelledLineTotalPaisa: 20000n,
      cancelledDiscountPaisa: 2000n,
      remainingQuantity: 1,
      remainingLineTotalPaisa: 10000n,
      remainingDiscountPaisa: 1000n,
    });
  });

  it("cancels the full line cleanly and floors fractional paisa", () => {
    expect(computeItemCancelLine(line, 3)).toEqual({
      cancelledLineTotalPaisa: 30000n,
      cancelledDiscountPaisa: 3000n,
      remainingQuantity: 0,
      remainingLineTotalPaisa: 0n,
      remainingDiscountPaisa: 0n,
    });
    const odd = { quantity: 3, lineTotalPaisa: 1000n, discountPaisa: 100n };
    expect(computeItemCancelLine(odd, 1)).toEqual({
      cancelledLineTotalPaisa: 333n,
      cancelledDiscountPaisa: 33n,
      remainingQuantity: 2,
      remainingLineTotalPaisa: 667n,
      remainingDiscountPaisa: 67n,
    });
  });

  it("refuses zero, negative, fractional and over-ordered quantities", () => {
    expect(() => computeItemCancelLine(line, 0)).toThrow(RangeError);
    expect(() => computeItemCancelLine(line, -1)).toThrow(RangeError);
    expect(() => computeItemCancelLine(line, 1.5)).toThrow(RangeError);
    expect(() => computeItemCancelLine(line, 4)).toThrow(RangeError);
  });
});

describe("reduceSellerOrderMoney", () => {
  it("reduces the net subtotal and platform-funded share pro-rata", () => {
    expect(
      reduceSellerOrderMoney(
        { subtotalPaisa: 27000n, platformFundedDiscountPaisa: 3000n, deliveryFeePaisa: 6000n },
        18000n,
        0n,
      ),
    ).toEqual({ subtotalPaisa: 9000n, platformFundedDiscountPaisa: 1000n, deliveryFeePaisa: 6000n });
  });

  it("removes the delivery fee only when the whole sub-order closes and clamps at zero", () => {
    expect(
      reduceSellerOrderMoney(
        { subtotalPaisa: 27000n, platformFundedDiscountPaisa: 3000n, deliveryFeePaisa: 6000n },
        27000n,
        6000n,
      ),
    ).toEqual({ subtotalPaisa: 0n, platformFundedDiscountPaisa: 0n, deliveryFeePaisa: 0n });
    expect(
      reduceSellerOrderMoney(
        { subtotalPaisa: 1000n, platformFundedDiscountPaisa: 100n, deliveryFeePaisa: 500n },
        5000n,
        900n,
      ),
    ).toEqual({ subtotalPaisa: 0n, platformFundedDiscountPaisa: 0n, deliveryFeePaisa: 0n });
  });
});

describe("computeReturnLineRefund", () => {
  const line = { lineTotalPaisa: 100000n, discountPaisa: 10000n, quantity: 3 };

  it("refunds the paid amount for the returned quantity", () => {
    expect(computeReturnLineRefund(line, 1)).toBe(30000n);
    expect(computeReturnLineRefund(line, 2)).toBe(60000n);
    expect(computeReturnLineRefund(line, 3)).toBe(90000n);
  });

  it("rounds down fractional paisa and never exceeds the paid line amount", () => {
    const odd = { lineTotalPaisa: 1000n, discountPaisa: 0n, quantity: 3 };
    expect(computeReturnLineRefund(odd, 1)).toBe(333n);
    expect(computeReturnLineRefund(odd, 2)).toBe(666n);
    const discounted = { lineTotalPaisa: 1000n, discountPaisa: 1000n, quantity: 2 };
    expect(computeReturnLineRefund(discounted, 2)).toBe(0n);
  });

  it("refuses zero, negative, fractional and over-ordered quantities", () => {
    expect(() => computeReturnLineRefund(line, 0)).toThrow(RangeError);
    expect(() => computeReturnLineRefund(line, -1)).toThrow(RangeError);
    expect(() => computeReturnLineRefund(line, 1.5)).toThrow(RangeError);
    expect(() => computeReturnLineRefund(line, 4)).toThrow(RangeError);
  });
});
