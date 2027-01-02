import { canBuy, discountBps, fakeDiscountFlag, saleState } from "./flash-sale-rules";
describe("flash sale rules", () => {
  it("discount bps from real original price", () => {
    expect(discountBps(100000n, 70000n)).toBe(3000);
    expect(discountBps(70000n, 70000n)).toBe(0);
  });
  it("flags raise-then-discount fake deals", () => {
    const now = new Date("2027-01-03T00:00:00Z");
    const r = fakeDiscountFlag({ originalPaisa: 150000n, salePaisa: 100000n, now,
      priceHistory: [{ pricePaisa: 100000n, at: new Date("2026-12-20T00:00:00Z") }] });
    expect(r.flagged).toBe(true);
    const honest = fakeDiscountFlag({ originalPaisa: 100000n, salePaisa: 70000n, now,
      priceHistory: [{ pricePaisa: 100000n, at: new Date("2026-12-20T00:00:00Z") }] });
    expect(honest.flagged).toBe(false);
  });
  it("expiry and sold-out states by server time", () => {
    const s = new Date("2027-01-03T10:00:00Z"), e = new Date("2027-01-03T12:00:00Z");
    expect(saleState(s, e, new Date("2027-01-03T09:00:00Z"), 10, 0)).toBe("upcoming");
    expect(saleState(s, e, new Date("2027-01-03T11:00:00Z"), 10, 10)).toBe("sold-out");
    expect(saleState(s, e, new Date("2027-01-03T12:00:00Z"), 10, 0)).toBe("ended");
  });
  it("no oversell, per-buyer limit", () => {
    expect(canBuy({ allocated: 5, sold: 5, perBuyerLimit: 2, buyerAlready: 0, qty: 1 }).ok).toBe(false);
    expect(canBuy({ allocated: 50, sold: 0, perBuyerLimit: 2, buyerAlready: 2, qty: 1 }).ok).toBe(false);
    expect(canBuy({ allocated: 50, sold: 0, perBuyerLimit: 2, buyerAlready: 1, qty: 1 }).ok).toBe(true);
  });
});
