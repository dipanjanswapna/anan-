const SENSITIVE_KEY = /authorization|cookie|password|secret|token|otp|credential|dsn|api[-_]?key/i;

/**
 * Copy an event value with secrets removed. Used by both browser and server
 * Sentry setup so a report never carries a session cookie, password, OTP,
 * bearer token or API key.
 */
export function scrubSentryData(value: unknown, depth = 0): unknown {
  if (depth > 6 || value == null) return value;
  if (Array.isArray(value)) return value.map((item) => scrubSentryData(item, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY.test(key) ? "[Filtered]" : scrubSentryData(item, depth + 1);
    }
    return out;
  }
  if (typeof value === "string" && value.length > 4000) return `${value.slice(0, 4000)}…`;
  return value;
}
