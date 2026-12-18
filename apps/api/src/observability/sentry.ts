import * as Sentry from "@sentry/node";

const SENSITIVE_KEY = /authorization|cookie|password|secret|token|otp|credential|dsn|api[-_]?key/i;

/**
 * Copy an event value with secrets removed. Used by beforeSend so an error
 * report never carries a bearer token, cookie, password, OTP or API key.
 */
export function scrubSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 6 || value == null) return value;
  if (Array.isArray(value)) return value.map((item) => scrubSensitiveData(item, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY.test(key) ? "[Filtered]" : scrubSensitiveData(item, depth + 1);
    }
    return out;
  }
  if (typeof value === "string" && value.length > 4000) return `${value.slice(0, 4000)}…`;
  return value;
}

let started = false;

/**
 * Start Sentry error tracking for the API. Does nothing when SENTRY_DSN is
 * empty, so local development and tests stay quiet. Traces are off unless
 * SENTRY_TRACES_SAMPLE_RATE is a positive number.
 */
export function initSentry(env: NodeJS.ProcessEnv = process.env): boolean {
  if (started) return true;
  const dsn = (env.SENTRY_DSN ?? "").trim();
  if (!dsn) return false;
  const rate = Number(env.SENTRY_TRACES_SAMPLE_RATE ?? 0);
  Sentry.init({
    dsn,
    environment: (env.SENTRY_ENVIRONMENT ?? env.NODE_ENV ?? "development").trim() || "development",
    release: (env.SENTRY_RELEASE ?? "").trim() || undefined,
    tracesSampleRate: Number.isFinite(rate) && rate > 0 ? Math.min(rate, 1) : 0,
    dataCollection: { userInfo: false, cookies: false, httpBodies: [] },
    beforeSend(event) {
      if (event.request) {
        if (event.request.headers) {
          event.request.headers = scrubSensitiveData(event.request.headers) as Record<string, string>;
        }
        if (event.request.data !== undefined) event.request.data = scrubSensitiveData(event.request.data);
        event.request.cookies = undefined;
      }
      if (event.extra) event.extra = scrubSensitiveData(event.extra) as Record<string, unknown>;
      if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
      return event;
    },
  });
  started = true;
  return true;
}

export function sentryStarted(): boolean {
  return started;
}

export function captureServerError(error: unknown, context?: Record<string, unknown>): void {
  if (!started) return;
  try {
    Sentry.captureException(error, context ? { extra: scrubSensitiveData(context) as Record<string, unknown> } : undefined);
  } catch {
    // Error reporting must never break the request.
  }
}

export async function flushSentry(timeoutMs = 2000): Promise<void> {
  if (!started) return;
  try {
    await Sentry.flush(timeoutMs);
  } catch {
    // ignore
  }
}

export function resetSentryForTests(): void {
  started = false;
}
