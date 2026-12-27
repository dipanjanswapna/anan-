import {
  canTransitionIncident,
  higherSeverity,
  incidentKey,
  isTerminalIncidentStatus,
  nextRecoveryState,
  sanitizeIncidentMessage,
  shouldEscalateIncident,
} from "./incident-rules";
import { FailureCategory, FailureSeverity, RecoveryPolicy } from "./failure-classification";

describe("incident rules", () => {
  it("builds a stable incident key", () => {
    expect(incidentKey({ category:       "FINANCIAL", errorCode: "PAYMENT_TIMEOUT", subsystem: "payments", relatedEntityType: "Order", relatedEntityId: "ord-1", provider: "sslcommerz" })).toBe(
      "financial:payment_timeout:payments:order:ord-1:sslcommerz",
    );
  });

  it("chooses the higher severity", () => {
    expect(higherSeverity(FailureSeverity.MEDIUM, FailureSeverity.HIGH)).toBe(FailureSeverity.HIGH);
    expect(higherSeverity(FailureSeverity.CRITICAL, FailureSeverity.LOW)).toBe(FailureSeverity.CRITICAL);
  });

  it("allows only defined transitions", () => {
    expect(canTransitionIncident("OPEN", "RESOLVED")).toBe(true);
    expect(canTransitionIncident("CLOSED", "OPEN")).toBe(true);
    expect(canTransitionIncident("CLOSED", "RESOLVED")).toBe(false);
    expect(isTerminalIncidentStatus("RESOLVED")).toBe(true);
    expect(isTerminalIncidentStatus("OPEN")).toBe(false);
  });

  it("sanitizes secrets and stack traces", () => {
    const text = sanitizeIncidentMessage("Payment failed\nat stack trace\nAuthorization: Bearer abcdefghijklmnopqrstuvwxyz123456\npassword=secret123");
    expect(text).toBe("Payment failed Authorization: Bearer [redacted] password=[redacted]");
    expect(text).not.toContain("stack trace");
    expect(text).not.toContain("secret123");
  });

  it("escalates critical, financial, manual, repeated, and aged incidents", () => {
    expect(shouldEscalateIncident({ severity: FailureSeverity.CRITICAL, attemptCount: 1, ageMinutes: 0 })).toBe(true);
    expect(shouldEscalateIncident({ severity: FailureSeverity.MEDIUM, attemptCount: 1, ageMinutes: 0, financialExposure: true })).toBe(true);
    expect(shouldEscalateIncident({ severity: FailureSeverity.MEDIUM, attemptCount: 1, ageMinutes: 0, recoveryPolicy: RecoveryPolicy.MANUAL_APPROVAL_REQUIRED })).toBe(true);
    expect(shouldEscalateIncident({ severity: FailureSeverity.MEDIUM, attemptCount: 5, ageMinutes: 0 })).toBe(true);
    expect(shouldEscalateIncident({ severity: FailureSeverity.HIGH, attemptCount: 1, ageMinutes: 30 })).toBe(true);
    expect(shouldEscalateIncident({ severity: FailureSeverity.LOW, attemptCount: 1, ageMinutes: 1 })).toBe(false);
  });

  it("computes the next recovery state", () => {
    expect(nextRecoveryState({ current: "NONE", outcome: "RETRY_SCHEDULED" })).toBe("RETRYING");
    expect(nextRecoveryState({ current: "RETRYING", outcome: "RECOVERED" })).toBe("RECOVERED");
    expect(nextRecoveryState({ current: "RETRYING", outcome: "FAILED" })).toBe("RETRYING");
    expect(nextRecoveryState({ current: "NONE", outcome: "FAILED" })).toBe("FAILED");
    expect(nextRecoveryState({ current: "RETRYING", outcome: "MANUAL_REQUIRED" })).toBe("MANUAL_REQUIRED");
  });
});
