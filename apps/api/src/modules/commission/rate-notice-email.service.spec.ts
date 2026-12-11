import { RateNoticeEmailService } from "./rate-notice-email.service";

describe("RateNoticeEmailService", () => {
  const config = (values: Record<string, string | undefined>) => ({
    get: (key: string, fallback?: unknown) => values[key] ?? fallback,
  });

  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("stays idle when no key or sender is configured", async () => {
    const service = new RateNoticeEmailService(config({}) as never);
    const result = await service.send({ email: "seller@example.com", storeName: "A", oldRateBps: 0, newRateBps: 1000 });
    expect(result).toEqual({ sent: false, reason: "not-configured" });
    expect(service.enabled()).toBe(false);
  });

  it("posts a plain-text notice through the email API when configured", async () => {
    const fetchMock = jest.fn(async () => new Response("{}", { status: 200 }));
    (globalThis as { fetch: unknown }).fetch = fetchMock;
    const service = new RateNoticeEmailService(config({ RESEND_API_KEY: "key", EMAIL_FROM: "ANAN <no-reply@anan.test>" }) as never);

    const result = await service.send({
      email: "seller@example.com", storeName: "Demo Store", oldRateBps: 0, newRateBps: 1000, reason: "New policy",
    });

    expect(result).toEqual({ sent: true });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
    expect(url).toContain("api.resend.com/emails");
    const body = JSON.parse(init.body);
    expect(body.to).toEqual(["seller@example.com"]);
    expect(body.subject).toContain("Demo Store");
    expect(body.text).toContain("0.00% to 10.00%");
    expect(body.text).toContain("New policy");
  });

  it("reports a refused email without throwing", async () => {
    (globalThis as { fetch: unknown }).fetch = jest.fn(async () => new Response("bad", { status: 401 }));
    const service = new RateNoticeEmailService(config({ RESEND_API_KEY: "key", EMAIL_FROM: "a@b.test" }) as never);
    await expect(service.send({ email: "seller@example.com", storeName: "A", oldRateBps: 0, newRateBps: 500 }))
      .resolves.toEqual({ sent: false, reason: "http-401" });
  });
});
