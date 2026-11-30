import {
  backoffDelayMs, expiredLeaseCutoff, OUTBOX_BASE_BACKOFF_MS, OUTBOX_MAX_BACKOFF_MS, shouldDeadLetter, truncateError,
} from "./outbox-policy";

describe("outbox policy", () => {
  it("backs off exponentially from the first failure", () => {
    expect(backoffDelayMs(1)).toBe(OUTBOX_BASE_BACKOFF_MS);
    expect(backoffDelayMs(2)).toBe(OUTBOX_BASE_BACKOFF_MS * 2);
    expect(backoffDelayMs(3)).toBe(OUTBOX_BASE_BACKOFF_MS * 4);
  });

  it("never exceeds the maximum backoff", () => {
    expect(backoffDelayMs(50)).toBe(OUTBOX_MAX_BACKOFF_MS);
    expect(backoffDelayMs(Number.NaN)).toBe(OUTBOX_BASE_BACKOFF_MS);
  });

  it("honours a custom base and cap", () => {
    expect(backoffDelayMs(2, 1000, 1500)).toBe(1500);
  });

  it("dead-letters once the attempt budget is exhausted", () => {
    expect(shouldDeadLetter(7, 8)).toBe(false);
    expect(shouldDeadLetter(8, 8)).toBe(true);
    expect(shouldDeadLetter(9, 8)).toBe(true);
    expect(shouldDeadLetter(1, 0)).toBe(true);
  });

  it("bounds and flattens operator-visible error text", () => {
    expect(truncateError(new Error("line one\nline two"))).toBe("line one line two");
    expect(truncateError("   ")).toBe("Unknown outbox dispatch failure.");
    expect(truncateError(undefined)).toBe("Unknown outbox dispatch failure.");
    expect(truncateError(new Error("x".repeat(50)), 10)).toHaveLength(10);
  });

  it("computes a lease cutoff in the past", () => {
    const now = new Date("2026-11-29T12:00:00.000Z");
    expect(expiredLeaseCutoff(now, 60_000).cutoff.toISOString()).toBe("2026-11-29T11:59:00.000Z");
    expect(expiredLeaseCutoff(now, 0).cutoff.toISOString()).toBe("2026-11-29T11:58:00.000Z");
  });
});
