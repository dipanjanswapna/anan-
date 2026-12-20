import { scrubSentryData } from "./sentry-scrub";

let started = false;

/**
 * Start Sentry in the browser. Runs only when NEXT_PUBLIC_SENTRY_DSN is set;
 * the SDK is imported lazily on the client, so pages without a DSN never
 * download it. Traces and replays stay off (errors only).
 */
export async function initSentryClient(): Promise<boolean> {
  if (started || typeof window === "undefined") return started;
  const dsn = (process.env.NEXT_PUBLIC_SENTRY_DSN ?? "").trim();
  if (!dsn) return false;
  started = true;
  try {
    const Sentry = await import("@sentry/nextjs");
    Sentry.init({
      dsn,
      environment: (process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? "production").trim() || "production",
      release: (process.env.NEXT_PUBLIC_SENTRY_RELEASE ?? "").trim() || undefined,
      tracesSampleRate: 0,
      replaysSessionSampleRate: 0,
      replaysOnErrorSampleRate: 0,
      dataCollection: { userInfo: false, cookies: false, httpBodies: [] },
      // Browser-extension scripts run in the page and throw errors that are
      // not ours (for example app:///executors/200.js). Drop those events.
      denyUrls: [
        /^app:\/\//i,
        /^chrome-extension:\/\//i,
        /^moz-extension:\/\//i,
        /^safari(-web)?-extension:\/\//i,
      ],
      beforeSend(event) {
        if (event.request) {
          if (event.request.headers) {
            event.request.headers = scrubSentryData(event.request.headers) as Record<string, string>;
          }
          if (event.request.data !== undefined) event.request.data = scrubSentryData(event.request.data);
          event.request.cookies = undefined;
        }
        if (event.extra) event.extra = scrubSentryData(event.extra) as Record<string, unknown>;
        if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
        return event;
      },
    });
    return true;
  } catch {
    started = false;
    return false;
  }
}

/** Report a React error-boundary failure when the browser SDK is active. */
export function captureClientError(error: unknown, extra?: Record<string, unknown>): void {
  if (!started) return;
  void import("@sentry/nextjs")
    .then((Sentry) =>
      Sentry.captureException(error, extra ? { extra: scrubSentryData(extra) as Record<string, unknown> } : undefined),
    )
    .catch(() => undefined);
}
