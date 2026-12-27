import { isPaidExpiryBlocked, paidExpiryDedupeKey } from "./seller-order-expiry-rules";

describe("isPaidExpiryBlocked", () => {
  it("blocks paid orders", () => {
    expect(isPaidExpiryBlocked("PAID")).toBe(true);
  });
  it("does not block unpaid orders", () => {
    expect(isPaidExpiryBlocked("UNPAID")).toBe(false);
    expect(isPaidExpiryBlocked(null)).toBe(false);
    expect(isPaidExpiryBlocked(undefined)).toBe(false);
  });
});

describe("paidExpiryDedupeKey", () => {
  it("is stable per seller order", () => {
    expect(paidExpiryDedupeKey("so1")).toBe("seller-order-expiry-paid:so1");
  });
});
