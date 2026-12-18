import * as Sentry from "@sentry/node";
import { captureServerError, initSentry, resetSentryForTests, scrubSensitiveData, sentryStarted } from "./sentry";

describe("API Sentry wiring", () => {
  afterEach(() => {
    resetSentryForTests();
    jest.restoreAllMocks();
  });

  it("stays off and does not call Sentry when SENTRY_DSN is empty", () => {
    const init = jest.spyOn(Sentry, "init").mockImplementation(() => undefined as never);
    const capture = jest.spyOn(Sentry, "captureException").mockImplementation(() => "id");
    expect(initSentry({})).toBe(false);
    captureServerError(new Error("boom"));
    expect(init).not.toHaveBeenCalled();
    expect(capture).not.toHaveBeenCalled();
  });

  it("initializes with the DSN, environment and no PII", () => {
    const init = jest.spyOn(Sentry, "init").mockImplementation(() => undefined as never);
    expect(initSentry({ SENTRY_DSN: "https://key@o1.ingest.sentry.io/1", SENTRY_ENVIRONMENT: "production", NODE_ENV: "production" })).toBe(true);
    expect(sentryStarted()).toBe(true);
    expect(init).toHaveBeenCalledWith(
      expect.objectContaining({ dsn: "https://key@o1.ingest.sentry.io/1", environment: "production", tracesSampleRate: 0, dataCollection: { userInfo: false, cookies: false, httpBodies: [] } }),
    );
  });

  it("captures server errors with scrubbed context", () => {
    jest.spyOn(Sentry, "init").mockImplementation(() => undefined as never);
    const capture = jest.spyOn(Sentry, "captureException").mockImplementation(() => "id");
    initSentry({ SENTRY_DSN: "https://key@o1.ingest.sentry.io/1" });
    captureServerError(new Error("boom"), { authorization: "Bearer secret-token", orderId: "o1", password: "p" });
    expect(capture).toHaveBeenCalledTimes(1);
    const options = capture.mock.calls[0][1] as { extra: Record<string, unknown> };
    expect(options.extra).toEqual({ authorization: "[Filtered]", orderId: "o1", password: "[Filtered]" });
  });

  it("scrubs nested sensitive fields in headers and bodies", () => {
    const clean = scrubSensitiveData({
      headers: { authorization: "Bearer abc", cookie: "anan_session=xyz", "user-agent": "curl" },
      body: { email: "a@b.com", password: "secret", otp: "123456", nested: { refreshToken: "t" } },
    }) as { headers: Record<string, string>; body: Record<string, unknown> };
    expect(clean.headers.authorization).toBe("[Filtered]");
    expect(clean.headers.cookie).toBe("[Filtered]");
    expect(clean.headers["user-agent"]).toBe("curl");
    expect(clean.body.password).toBe("[Filtered]");
    expect(clean.body.otp).toBe("[Filtered]");
    expect(clean.body.email).toBe("a@b.com");
    expect((clean.body.nested as Record<string, string>).refreshToken).toBe("[Filtered]");
  });
});
