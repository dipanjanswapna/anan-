import { isFullyRefunded } from "./refund-status-rules";

describe("isFullyRefunded", () => {
  it("returns true when the refunded seller order is the only one", () => {
    expect(isFullyRefunded([{ id: "s1", status: "DELIVERED", hasRefundedReturn: false }], "s1")).toBe(true);
  });
  it("returns true when siblings are cancelled or refunded", () => {
    expect(isFullyRefunded(
      [
        { id: "s1", status: "DELIVERED", hasRefundedReturn: false },
        { id: "s2", status: "CANCELLED", hasRefundedReturn: false },
        { id: "s3", status: "DELIVERED", hasRefundedReturn: true },
      ],
      "s1",
    )).toBe(true);
  });
  it("returns false when a sibling is still delivered without refund", () => {
    expect(isFullyRefunded(
      [
        { id: "s1", status: "DELIVERED", hasRefundedReturn: false },
        { id: "s2", status: "DELIVERED", hasRefundedReturn: false },
      ],
      "s1",
    )).toBe(false);
  });
  it("returns false for empty siblings", () => {
    expect(isFullyRefunded([], "s1")).toBe(false);
  });
});
