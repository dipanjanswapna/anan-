export const OUTBOX_BASE_BACKOFF_MS = 5_000;
export const OUTBOX_MAX_BACKOFF_MS = 15 * 60 * 1000;
export const OUTBOX_MAX_ERROR_LENGTH = 2_000;

/**
 * Exponential backoff for a failed delivery attempt. `attempts` is the number
 * of attempts already made (1 for the first failure), so the first retry waits
 * one base interval and each further failure doubles the wait up to the cap.
 */
export function backoffDelayMs(attempts: number, baseDelayMs = OUTBOX_BASE_BACKOFF_MS, maxDelayMs = OUTBOX_MAX_BACKOFF_MS): number {
  const safeBase = Number.isFinite(baseDelayMs) && baseDelayMs > 0 ? baseDelayMs : OUTBOX_BASE_BACKOFF_MS;
  const safeMax = Number.isFinite(maxDelayMs) && maxDelayMs >= safeBase ? maxDelayMs : OUTBOX_MAX_BACKOFF_MS;
  const exponent = Math.min(Math.max(Math.trunc(attempts) || 1, 1) - 1, 10);
  return Math.min(safeBase * 2 ** exponent, safeMax);
}

/** True when the event has exhausted its retry budget and must be dead-lettered. */
export function shouldDeadLetter(attempts: number, maxAttempts: number): boolean {
  const budget = Math.max(Math.trunc(maxAttempts) || 1, 1);
  return attempts >= budget;
}

/** Keeps operator-visible failure text bounded and free of stack traces. */
export function truncateError(error: unknown, maxLength = OUTBOX_MAX_ERROR_LENGTH): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "Unknown outbox dispatch failure.";
  const normalized = raw.replace(/\s+/g, " ").trim() || "Unknown outbox dispatch failure.";
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1)}…` : normalized;
}

export interface OutboxLeaseCutoff {
  /** Events locked before this instant are considered abandoned by a crashed worker. */
  cutoff: Date;
}

export function expiredLeaseCutoff(now: Date, leaseMs: number): OutboxLeaseCutoff {
  const safeLease = Number.isFinite(leaseMs) && leaseMs > 0 ? leaseMs : 120_000;
  return { cutoff: new Date(now.getTime() - safeLease) };
}
