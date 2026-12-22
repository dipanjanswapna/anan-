import { canTransitionReturnStatus, isTerminalReturnStatus, isReturnStatus } from "./return-lifecycle";

describe("return lifecycle", () => {
  it("allows the documented happy path", () => {
    const path = ["REQUESTED", "UNDER_REVIEW", "APPROVED", "PICKUP_SCHEDULED", "PICKED_UP", "RETURNED", "INSPECTED", "REFUND_PROCESSING", "REFUNDED"];
    for (let i = 0; i < path.length - 1; i++) {
      expect(canTransitionReturnStatus(path[i], path[i + 1])).toBe(true);
    }
  });

  it("rejects terminal regression", () => {
    expect(canTransitionReturnStatus("REFUNDED", "REQUESTED")).toBe(false);
    expect(canTransitionReturnStatus("REJECTED", "APPROVED")).toBe(false);
    expect(canTransitionReturnStatus("CANCELLED", "REQUESTED")).toBe(false);
  });

  it("rejects invalid jumps", () => {
    expect(canTransitionReturnStatus("REQUESTED", "REFUNDED")).toBe(false);
    expect(canTransitionReturnStatus("APPROVED", "REFUNDED")).toBe(false);
    expect(canTransitionReturnStatus("INSPECTED", "PICKUP_SCHEDULED")).toBe(false);
  });

  it("allows dispute from active states and resolution", () => {
    expect(canTransitionReturnStatus("APPROVED", "DISPUTED")).toBe(true);
    expect(canTransitionReturnStatus("DISPUTED", "UNDER_REVIEW")).toBe(true);
    expect(canTransitionReturnStatus("DISPUTED", "REFUND_PROCESSING")).toBe(true);
  });

  it("allows reopen after rejection", () => {
    expect(canTransitionReturnStatus("REJECTED", "REQUESTED")).toBe(true);
  });

  it("terminal detection", () => {
    expect(isTerminalReturnStatus("REFUNDED")).toBe(true);
    expect(isTerminalReturnStatus("APPROVED")).toBe(false);
  });

  it("status validation", () => {
    expect(isReturnStatus("INSPECTED")).toBe(true);
    expect(isReturnStatus("FOO")).toBe(false);
  });
});