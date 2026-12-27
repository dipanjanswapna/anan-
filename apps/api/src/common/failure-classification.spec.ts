import {
  classifyFailure,
  FailureCategory,
  FailureSeverity,
  isFinancialFailure,
  RecoveryPolicy,
  requiresManualApproval,
} from "./failure-classification";

describe("failure classification", () => {
  it("classifies a declined payment as non-retryable financial failure", () => {
    const result = classifyFailure({ code: "PAYMENT_DECLINED" });
    expect(result.category).toBe(FailureCategory.FINANCIAL);
    expect(result.severity).toBe(FailureSeverity.MEDIUM);
    expect(result.recoveryPolicy).toBe(RecoveryPolicy.NON_RETRYABLE);
    expect(result.escalationRequired).toBe(false);
  });

  it("classifies a payment timeout as verify-before-retry", () => {
    const result = classifyFailure({ code: "PAYMENT_TIMEOUT" });
    expect(result.category).toBe(FailureCategory.FINANCIAL);
    expect(result.severity).toBe(FailureSeverity.HIGH);
    expect(result.recoveryPolicy).toBe(RecoveryPolicy.VERIFY_BEFORE_RETRY);
    expect(result.escalationRequired).toBe(true);
  });

  it("classifies duplicate payment as critical manual approval", () => {
    const result = classifyFailure({ code: "DUPLICATE_PAYMENT" });
    expect(result.severity).toBe(FailureSeverity.CRITICAL);
    expect(result.recoveryPolicy).toBe(RecoveryPolicy.MANUAL_APPROVAL_REQUIRED);
    expect(requiresManualApproval(result)).toBe(true);
  });

  it("classifies unknown codes with money impact as financial high severity", () => {
    const result = classifyFailure({ code: "UNKNOWN_CODE", affectedMoney: true });
    expect(result.category).toBe(FailureCategory.FINANCIAL);
    expect(result.severity).toBe(FailureSeverity.HIGH);
    expect(result.recoveryPolicy).toBe(RecoveryPolicy.VERIFY_BEFORE_RETRY);
    expect(isFinancialFailure(result)).toBe(true);
  });

  it("classifies 5xx server errors as application high severity", () => {
    const result = classifyFailure({ code: "SOMETHING_NEW", httpStatus: 503 });
    expect(result.category).toBe(FailureCategory.APPLICATION);
    expect(result.severity).toBe(FailureSeverity.HIGH);
    expect(result.escalationRequired).toBe(true);
  });

  it("classifies generic failures with safe defaults", () => {
    const result = classifyFailure({ code: "SOMETHING_ELSE" });
    expect(result.category).toBe(FailureCategory.APPLICATION);
    expect(result.severity).toBe(FailureSeverity.MEDIUM);
    expect(result.recoveryPolicy).toBe(RecoveryPolicy.VERIFY_BEFORE_RETRY);
    expect(result.escalationRequired).toBe(false);
  });

  it("classifies security and communication failures", () => {
    expect(classifyFailure({ code: "REPLAYED_WEBHOOK" }).category).toBe(FailureCategory.SECURITY);
    expect(classifyFailure({ code: "SMS_DELIVERY_FAILED" }).severity).toBe(FailureSeverity.LOW);
    expect(classifyFailure({ code: "WORKER_CRASH" }).category).toBe(FailureCategory.INFRASTRUCTURE);
  });

  it("normalizes lowercase and whitespace codes", () => {
    const result = classifyFailure({ code: "  payment_timeout  " });
    expect(result.severity).toBe(FailureSeverity.HIGH);
  });
});
