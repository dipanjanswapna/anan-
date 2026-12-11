import { platformFundedShare } from "./platform-funding";

describe("platformFundedShare", () => {
  const lines = [
    { key: "a", lineTotalPaisa: 100_000n, discountPaisa: 20_000n },
    { key: "b", lineTotalPaisa: 300_000n, discountPaisa: 60_000n },
  ];

  it("ignores seller-funded campaigns", () => {
    const share = platformFundedShare(
      [{ campaignId: "seller-coupon", amountPaisa: 80_000n, lineKeys: ["a", "b"] }],
      new Set(["platform-sale"]),
      lines,
    );
    expect(share, ).toBe(0n);
  });

  it("adds a platform campaign share back to the seller base", () => {
    const share = platformFundedShare(
      [{ campaignId: "platform-sale", amountPaisa: 80_000n, lineKeys: ["a", "b"] }],
      new Set(["platform-sale"]),
      lines,
    );
    // Weighted 1:3, so 20,000 and 60,000 paisa.
    expect(share).toBe(80_000n);
  });

  it("only counts targeted lines", () => {
    const share = platformFundedShare(
      [{ campaignId: "platform-sale", amountPaisa: 20_000n, lineKeys: ["a"] }],
      new Set(["platform-sale"]),
      lines,
    );
    expect(share).toBe(20_000n);
  });

  it("never exceeds the group's real discount", () => {
    const share = platformFundedShare(
      [{ campaignId: "platform-sale", amountPaisa: 500_000n, lineKeys: ["a", "b"] }],
      new Set(["platform-sale"]),
      lines,
    );
    expect(share).toBe(80_000n);
  });

  it("returns zero for empty lines or empty applications", () => {
    expect(platformFundedShare([], new Set(["x"]), lines)).toBe(0n);
    expect(platformFundedShare([{ campaignId: "x", amountPaisa: 10n, lineKeys: ["a"] }], new Set(["x"]), [])).toBe(0n);
  });
});
