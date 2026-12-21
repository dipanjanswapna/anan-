import { computePartialCancelTotals, computeReturnLineRefund } from "./order-money";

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
