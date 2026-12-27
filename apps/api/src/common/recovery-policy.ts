/**
 * Pure recovery retry policy for ANAN.
 *
 * This module classifies whether a recorded recovery job may be retried
 * automatically, how many attempts it gets and how long to wait between
 * attempts. It performs no I/O and never decides whether a recovery action
 * is financially safe to execute; callers must still enforce idempotency.
 */

export const RECOVERY_OPERATIONS = [
  "PAYMENT_VERIFY",
  "COURIER_BOOKING_CHECK",
  "REFUND_VERIFY",
  "INCIDENT_REPLAY",
] as const;

export type RecoveryOperation = (typeof RECOVERY_OPERATIONS)[number];

export interface RecoveryPolicyInput {
  operation: string;
  attemptCount: number;
  maxAttempts?: number;
  financialExposure?: boolean;
}

export interface RecoveryPolicyDecision {
  retryable: boolean;
  maxAttempts: number;
  delayMs: number;
  deadLetter: boolean;
}

const DEFAULT_MAX_ATTEMPTS: Record<RecoveryOperation, number> = {
  PAYMENT_VERIFY: 5,
  COURIER_BOOKING_CHECK: 5,
  REFUND_VERIFY: 5,
  INCIDENT_REPLAY: 8,
};

const SAFE_AUTOMATIC: Set<RecoveryOperation> = new Set([
  "COURIER_BOOKING_CHECK",
  "INCIDENT_REPLAY",
]);

export function isKnownRecoveryOperation(operation: string): operation is RecoveryOperation {
  return (RECOVERY_OPERATIONS as readonly string[]).includes(operation);
}

export function defaultMaxAttempts(operation: string): number {
  if (isKnownRecoveryOperation(operation)) return DEFAULT_MAX_ATTEMPTS[operation];
  return 3;
}

/**
 * Financially exposed operations are never retried automatically; they require
 * verification or manual approval first.
 */
export function isAutomaticRetryAllowed(operation: string, financialExposure = false): boolean {
  if (financialExposure) return false;
  if (!isKnownRecoveryOperation(operation)) return false;
  return SAFE_AUTOMATIC.has(operation);
}

export function recoveryBackoffMs(attemptCount: number, baseMs = 5_000, capMs = 15 * 60 * 1000): number {
  const safeBase = Number.isFinite(baseMs) && baseMs > 0 ? baseMs : 5_000;
  const safeCap = Number.isFinite(capMs) && capMs >= safeBase ? capMs : 15 * 60 * 1000;
  const exponent = Math.min(Math.max(Math.trunc(attemptCount) || 1, 1) - 1, 10);
  return Math.min(safeBase * 2 ** exponent, safeCap);
}

export function decideRecoveryRetry(input: RecoveryPolicyInput): RecoveryPolicyDecision {
  const maxAttempts = input.maxAttempts && input.maxAttempts > 0 ? input.maxAttempts : defaultMaxAttempts(input.operation);
  const attempts = Math.max(0, Math.trunc(input.attemptCount) || 0);
  const deadLetter = attempts >= maxAttempts;
  const automatic = isAutomaticRetryAllowed(input.operation, input.financialExposure);
  const retryable = !deadLetter && (automatic || !input.financialExposure);
  // Financial operations remain retryable only through verification, not
  // automatic; mark them non-retryable for the automatic worker.
  const effectiveRetryable = automatic ? retryable : false;
  return {
    retryable: effectiveRetryable,
    maxAttempts,
    delayMs: recoveryBackoffMs(attempts + 1),
    deadLetter,
  };
}