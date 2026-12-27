/**
 * Shared failure classification rules for ANAN.
 *
 * This module is intentionally pure. It does not perform I/O, mutate state,
 * or decide whether a recovery action is safe to execute. It only classifies
 * a failure so callers can record, retry, escalate, or communicate it
 * consistently.
 */

export enum FailureCategory {
  BUSINESS = "BUSINESS",
  FINANCIAL = "FINANCIAL",
  EXTERNAL_PROVIDER = "EXTERNAL_PROVIDER",
  INFRASTRUCTURE = "INFRASTRUCTURE",
  APPLICATION = "APPLICATION",
  COMMUNICATION = "COMMUNICATION",
  SECURITY = "SECURITY",
}

export enum FailureSeverity {
  CRITICAL = "CRITICAL",
  HIGH = "HIGH",
  MEDIUM = "MEDIUM",
  LOW = "LOW",
  INFORMATIONAL = "INFORMATIONAL",
}

export enum RecoveryPolicy {
  SAFE_AUTOMATIC_RETRY = "SAFE_AUTOMATIC_RETRY",
  VERIFY_BEFORE_RETRY = "VERIFY_BEFORE_RETRY",
  MANUAL_APPROVAL_REQUIRED = "MANUAL_APPROVAL_REQUIRED",
  NON_RETRYABLE = "NON_RETRYABLE",
}

export interface FailureClassificationInput {
  code?: string;
  httpStatus?: number;
  affectedMoney?: boolean;
  subsystem?: string;
}

export interface FailureClassification {
  category: FailureCategory;
  severity: FailureSeverity;
  recoveryPolicy: RecoveryPolicy;
  escalationRequired: boolean;
}

const CLASSIFICATIONS: Record<string, FailureClassification> = {
  ORDER_CREATION_FAILED: {
    category: FailureCategory.BUSINESS,
    severity: FailureSeverity.HIGH,
    recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
    escalationRequired: true,
  },
  PAYMENT_DECLINED: {
    category: FailureCategory.FINANCIAL,
    severity: FailureSeverity.MEDIUM,
    recoveryPolicy: RecoveryPolicy.NON_RETRYABLE,
    escalationRequired: false,
  },
  PAYMENT_TIMEOUT: {
    category: FailureCategory.FINANCIAL,
    severity: FailureSeverity.HIGH,
    recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
    escalationRequired: true,
  },
  PAYMENT_VERIFICATION_FAILED: {
    category: FailureCategory.FINANCIAL,
    severity: FailureSeverity.HIGH,
    recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
    escalationRequired: true,
  },
  DUPLICATE_PAYMENT: {
    category: FailureCategory.FINANCIAL,
    severity: FailureSeverity.CRITICAL,
    recoveryPolicy: RecoveryPolicy.MANUAL_APPROVAL_REQUIRED,
    escalationRequired: true,
  },
  REFUND_FAILED: {
    category: FailureCategory.FINANCIAL,
    severity: FailureSeverity.HIGH,
    recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
    escalationRequired: true,
  },
  COD_DISCREPANCY: {
    category: FailureCategory.FINANCIAL,
    severity: FailureSeverity.HIGH,
    recoveryPolicy: RecoveryPolicy.MANUAL_APPROVAL_REQUIRED,
    escalationRequired: true,
  },
  GATEWAY_UNAVAILABLE: {
    category: FailureCategory.EXTERNAL_PROVIDER,
    severity: FailureSeverity.HIGH,
    recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
    escalationRequired: true,
  },
  COURIER_API_UNAVAILABLE: {
    category: FailureCategory.EXTERNAL_PROVIDER,
    severity: FailureSeverity.MEDIUM,
    recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
    escalationRequired: false,
  },
  COURIER_BOOKING_TIMEOUT: {
    category: FailureCategory.EXTERNAL_PROVIDER,
    severity: FailureSeverity.HIGH,
    recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
    escalationRequired: true,
  },
  MISSING_WEBHOOK: {
    category: FailureCategory.EXTERNAL_PROVIDER,
    severity: FailureSeverity.MEDIUM,
    recoveryPolicy: RecoveryPolicy.SAFE_AUTOMATIC_RETRY,
    escalationRequired: false,
  },
  DATABASE_UNAVAILABLE: {
    category: FailureCategory.INFRASTRUCTURE,
    severity: FailureSeverity.CRITICAL,
    recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
    escalationRequired: true,
  },
  WORKER_CRASH: {
    category: FailureCategory.INFRASTRUCTURE,
    severity: FailureSeverity.HIGH,
    recoveryPolicy: RecoveryPolicy.SAFE_AUTOMATIC_RETRY,
    escalationRequired: true,
  },
  QUEUE_BACKLOG: {
    category: FailureCategory.INFRASTRUCTURE,
    severity: FailureSeverity.MEDIUM,
    recoveryPolicy: RecoveryPolicy.SAFE_AUTOMATIC_RETRY,
    escalationRequired: false,
  },
  UNHANDLED_EXCEPTION: {
    category: FailureCategory.APPLICATION,
    severity: FailureSeverity.HIGH,
    recoveryPolicy: RecoveryPolicy.NON_RETRYABLE,
    escalationRequired: true,
  },
  INVALID_DATA: {
    category: FailureCategory.APPLICATION,
    severity: FailureSeverity.MEDIUM,
    recoveryPolicy: RecoveryPolicy.NON_RETRYABLE,
    escalationRequired: false,
  },
  AUTHORIZATION_FAILURE: {
    category: FailureCategory.SECURITY,
    severity: FailureSeverity.HIGH,
    recoveryPolicy: RecoveryPolicy.NON_RETRYABLE,
    escalationRequired: true,
  },
  UNAUTHORIZED_TRANSACTION: {
    category: FailureCategory.SECURITY,
    severity: FailureSeverity.CRITICAL,
    recoveryPolicy: RecoveryPolicy.MANUAL_APPROVAL_REQUIRED,
    escalationRequired: true,
  },
  REPLAYED_WEBHOOK: {
    category: FailureCategory.SECURITY,
    severity: FailureSeverity.HIGH,
    recoveryPolicy: RecoveryPolicy.NON_RETRYABLE,
    escalationRequired: true,
  },
  EMAIL_DELIVERY_FAILED: {
    category: FailureCategory.COMMUNICATION,
    severity: FailureSeverity.LOW,
    recoveryPolicy: RecoveryPolicy.SAFE_AUTOMATIC_RETRY,
    escalationRequired: false,
  },
  SMS_DELIVERY_FAILED: {
    category: FailureCategory.COMMUNICATION,
    severity: FailureSeverity.LOW,
    recoveryPolicy: RecoveryPolicy.SAFE_AUTOMATIC_RETRY,
    escalationRequired: false,
  },
};

export function classifyFailure(input: FailureClassificationInput): FailureClassification {
  const code = (input.code ?? "").trim().toUpperCase();
  const classified = CLASSIFICATIONS[code];
  if (classified) return classified;

  if (input.affectedMoney) {
    return {
      category: FailureCategory.FINANCIAL,
      severity: FailureSeverity.HIGH,
      recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
      escalationRequired: true,
    };
  }

  if (input.httpStatus && input.httpStatus >= 500) {
    return {
      category: FailureCategory.APPLICATION,
      severity: FailureSeverity.HIGH,
      recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
      escalationRequired: true,
    };
  }

  return {
    category: FailureCategory.APPLICATION,
    severity: FailureSeverity.MEDIUM,
    recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
    escalationRequired: false,
  };
}

export function isFinancialFailure(classification: FailureClassification): boolean {
  return classification.category === FailureCategory.FINANCIAL;
}

export function requiresManualApproval(classification: FailureClassification): boolean {
  return classification.recoveryPolicy === RecoveryPolicy.MANUAL_APPROVAL_REQUIRED;
}
