import { shouldMarkCodParentPaid } from "./cod-parent-payment-rules";

describe("shouldMarkCodParentPaid", () => {
  it("marks paid when all delivered and COD", () => {
    expect(shouldMarkCodParentPaid("CASH_ON_DELIVERY", true)).toBe(true);
  });
  it("does not mark paid when not all delivered", () => {
    expect(shouldMarkCodParentPaid("CASH_ON_DELIVERY", false)).toBe(false);
  });
  it("does not mark paid for non-COD", () => {
    expect(shouldMarkCodParentPaid("ONLINE", true)).toBe(false);
    expect(shouldMarkCodParentPaid(null, true)).toBe(false);
  });
});
