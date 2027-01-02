import { autoApproveReturn, returnRefundMath, returnWindowDays, withinReturnWindow } from "./return-window-rules";
describe("returns", () => {
  it("window default 7, boundary inclusive", () => {
    expect(returnWindowDays(undefined)).toBe(7);
    expect(returnWindowDays("14")).toBe(14);
    expect(returnWindowDays("junk")).toBe(7);
    const delivered = new Date("2027-01-01T10:00:00Z");
    expect(withinReturnWindow(delivered, 7, new Date("2027-01-08T10:00:00Z"))).toBe(true);
    expect(withinReturnWindow(delivered, 7, new Date("2027-01-08T10:00:01Z"))).toBe(false);
  });
  it("seller-fault reasons auto-approve", () => {
    expect(autoApproveReturn("DAMAGED")).toBe(true);
    expect(autoApproveReturn("WRONG_ITEM")).toBe(true);
    expect(autoApproveReturn("OTHER")).toBe(false);
  });
  it("partial refund math: commission reversed on refunded part, seller bears return delivery", () => {
    const r = returnRefundMath({ refundPaisa: 50000n, commissionRateBps: 1000, returnDeliveryPaisa: 6000n });
    expect(r.customerRefundPaisa).toBe(50000n);
    expect(r.commissionReversedPaisa).toBe(5000n);
    expect(r.sellerDebitPaisa).toBe(50000n - 5000n + 6000n);
  });
});
