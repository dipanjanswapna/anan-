import {
  decideRecoveryRetry,
  defaultMaxAttempts,
  isAutomaticRetryAllowed,
  isKnownRecoveryOperation,
  recoveryBackoffMs,
  RECOVERY_OPERATIONS,
} from "./recovery-policy";

describe("recovery policy", () => {
  it("knows the recovery operations", () => {
    expect(isKnownRecoveryOperation("PAYMENT_VERIFY")).toBe(true);
    expect(isKnownRecoveryOperation("NOPE")).toBe(false);
    expect(RECOVERY_OPERATIONS).toContain("REFUND_VERIFY");
  });

  it("gives defaults per operation", () => {
    expect(defaultMaxAttempts("PAYMENT_VERIFY")).toBe(5);
    expect(defaultMaxAttempts("UNKNOWN")).toBe(3);
  });

  it("never auto-retries financially exposed work", () => {
    expect(isAutomaticRetryAllowed("COURIER_BOOKING_CHECK", true)).toBe(false);
    expect(isAutomaticRetryAllowed("COURIER_BOOKING_CHECK", false)).toBe(true);
    expect(isAutomaticRetryAllowed("PAYMENT_VERIFY", false)).toBe(false);
  });

  it("decides retryable vs dead-letter", () => {
    const first = decideRecoveryRetry({ operation: "COURIER_BOOKING_CHECK", attemptCount: 0 });
    expect(first.retryable).toBe(true);
    expect(first.deadLetter).toBe(false);
    const exhausted = decideRecoveryRetry({ operation: "COURIER_BOOKING_CHECK", attemptCount: 5, maxAttempts: 5 });
    expect(exhausted.deadLetter).toBe(true);
    expect(exhausted.retryable).toBe(false);
  });

  it("backs off with a cap", () => {
    expect(recoveryBackoffMs(1)).toBe(5000);
    expect(recoveryBackoffMs(100)).toBe(15 * 60 * 1000);
  });
});