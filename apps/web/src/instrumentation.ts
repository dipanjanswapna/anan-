import type { Instrumentation } from "next";

/**
 * Next.js server instrumentation. Error tracking starts only on the Node
 * runtime and only when SENTRY_DSN is set, so edge work stays unchanged.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { initSentryServer } = await import("./lib/sentry-server");
    await initSentryServer();
  }
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { captureRequestError } = await import("./lib/sentry-server");
    await captureRequestError(error, { path: request.path, method: request.method }, context);
  }
};
