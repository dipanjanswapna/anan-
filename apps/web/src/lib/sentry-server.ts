import { scrubSentryData } from "./sentry-scrub";

let started = false;

/**
 * Start Sentry in the Next.js Node server runtime. Runs only when the
 * server-only SENTRY_DSN is set. Errors only: traces and replays are off.
 */
export async function initSentryServer(): Promise<boolean> {
  if (started) return started;
  const dsn = (process.env.SENTRY_DSN ?? "").trim();
  if (!dsn) return false;
  started = true;
  try {
    const Sentry = await import("@sentry/nextjs");
    Sentry.init({
      dsn,
      environment: (process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? "production").trim() || "production",
      release: (process.env.SENTRY_RELEASE ?? "").trim() || undefined,
      tracesSampleRate: 0,
      dataCollection: { userInfo: false, cookies: false, httpBodies: [] },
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

export function serverSentryStarted(): boolean {
  return started;
}

/** Called by Next `onRequestError` for errors thrown in server routes/pages. */
export async function captureRequestError(
  error: unknown,
  request: { path?: string; method?: string },
  context: { routerKind?: string; routePath?: string; routeType?: string },
): Promise<void> {
  if (!started) return;
  try {
    const Sentry = await import("@sentry/nextjs");
    Sentry.captureException(error, {
      extra: scrubSentryData({
        path: request.path,
        method: request.method,
        routerKind: context.routerKind,
        routePath: context.routePath,
        routeType: context.routeType,
      }) as Record<string, unknown>,
    });
  } catch {
    // never throw from error reporting
  }
}
