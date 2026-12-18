import { ServiceUnavailableException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { EmailDeliveryService, resolveEmailProvider } from "./email-delivery.service";

function service(values: Record<string, string>): EmailDeliveryService {
  const config = { get: (name: string) => values[name] } as unknown as ConfigService;
  return new EmailDeliveryService(config);
}

test("resolveEmailProvider prefers Resend, falls back to SMTP, and keeps mock out of production", () => {
  expect(
    resolveEmailProvider({ requested: "auto", resendApiKey: "re_1", emailFrom: "ANAN <a@b.co>", smtpHost: "smtp.co", smtpFrom: "x@y.co" }),
  ).toBe("resend");
  expect(resolveEmailProvider({ requested: "", smtpHost: "smtp.co", smtpFrom: "x@y.co" })).toBe("smtp");
  expect(resolveEmailProvider({ requested: "resend", resendApiKey: "re_1" })).toBe("none");
  expect(resolveEmailProvider({ requested: "mock", nodeEnv: "production" })).toBe("none");
  expect(resolveEmailProvider({ requested: "bogus", resendApiKey: "re_1", emailFrom: "a@b.co" })).toBe("none");
});

test("Resend provider posts the message to the Resend API", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const originalFetch = global.fetch;
  global.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return { ok: true, status: 200, text: async () => "", json: async () => ({ id: "em_1" }) } as Response;
  }) as typeof fetch;
  try {
    const email = service({ NODE_ENV: "production", EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_secret", EMAIL_FROM: "ANAN <no-reply@anan.test>" });
    expect(email.providerName()).toBe("resend");
    expect(email.isConfigured()).toBe(true);
    await email.send("buyer@example.com", "Your code", "Code is 123456");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    expect(calls[0].init.method).toBe("POST");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer re_secret");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      from: "ANAN <no-reply@anan.test>",
      to: ["buyer@example.com"],
      subject: "Your code",
      text: "Code is 123456",
    });
  } finally {
    global.fetch = originalFetch;
  }
});

test("Resend failure throws ServiceUnavailable and does not leak the key", async () => {
  const originalFetch = global.fetch;
  const warnings: string[] = [];
  global.fetch = (async () => ({ ok: false, status: 403, text: async () => "domain not verified" }) as Response) as typeof fetch;
  try {
    const email = service({ NODE_ENV: "production", EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_secret", EMAIL_FROM: "ANAN <no-reply@anan.test>" });
    const logger = (email as unknown as { logger: { warn: (message: string) => void } }).logger;
    logger.warn = (message: string) => warnings.push(message);
    await expect(email.send("buyer@example.com", "Hi", "Body")).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(warnings.some((line) => line.includes("HTTP 403"))).toBe(true);
    expect(warnings.every((line) => !line.includes("re_secret"))).toBe(true);
  } finally {
    global.fetch = originalFetch;
  }
});

test("Production without a provider fails closed and never sends", async () => {
  const originalFetch = global.fetch;
  let called = false;
  global.fetch = (async () => {
    called = true;
    return { ok: true } as Response;
  }) as typeof fetch;
  try {
    const email = service({ NODE_ENV: "production", EMAIL_PROVIDER: "auto" });
    expect(email.isConfigured()).toBe(false);
    await expect(email.send("buyer@example.com", "Hi", "Body")).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(called).toBe(false);
  } finally {
    global.fetch = originalFetch;
  }
});

test("Mock mode stays in memory outside production", async () => {
  const email = service({ NODE_ENV: "development", EMAIL_PROVIDER: "mock" });
  await email.send("dev@example.com", "Test", "Mock body");
  expect(email.isMockActive()).toBe(true);
  expect(email.lastMockMessage()).toEqual({ to: "dev@example.com", subject: "Test", text: "Mock body" });
});
