import {
  SslCommerzClient,
  SslCommerzError,
  assertGatewayUrl,
  bdtToPaisa,
  paisaToBdt,
  readSslCommerzConfig,
} from "./sslcommerz.client";

const baseEnv = {
  NODE_ENV: "test",
  SSLCOMMERZ_STORE_ID: "testbox",
  SSLCOMMERZ_STORE_PASSWORD: "qwerty",
  SSLCOMMERZ_IS_LIVE: "false",
  ANAN_PUBLIC_WEB_URL: "https://anan.example",
  ANAN_PUBLIC_API_URL: "https://api.anan.example",
} as NodeJS.ProcessEnv;

describe("SSLCommerz money conversion", () => {
  it("converts integer paisa to the 2-decimal provider amount", () => {
    expect(paisaToBdt(1000n)).toBe("10.00");
    expect(paisaToBdt(123456n)).toBe("1234.56");
    expect(paisaToBdt(50n)).toBe("0.50");
  });

  it("rejects a negative amount instead of formatting it", () => {
    expect(() => paisaToBdt(-1n)).toThrow(SslCommerzError);
  });

  it("parses a provider amount back to exact paisa", () => {
    expect(bdtToPaisa("100")).toBe(10000n);
    expect(bdtToPaisa("1234.5")).toBe(123450n);
    expect(bdtToPaisa("1234.56")).toBe(123456n);
    expect(bdtToPaisa(10.25)).toBe(1025n);
  });

  it("refuses a malformed or over-precise provider amount", () => {
    for (const value of ["", "abc", "12.345", "-5.00", "1e5", "1,000.00", null, undefined]) {
      expect(bdtToPaisa(value)).toBeNull();
    }
  });
});

describe("gateway URL validation", () => {
  it("accepts an HTTPS sandbox checkout URL", () => {
    const url = "https://sandbox.sslcommerz.com/gwprocess/v4/gw.php?Q=PAY&SESSIONKEY=ABC";
    expect(assertGatewayUrl(url, false)).toBe(url);
  });

  it("rejects plain HTTP, foreign hosts and junk", () => {
    expect(() => assertGatewayUrl("http://sandbox.sslcommerz.com/gw.php", false)).toThrow(SslCommerzError);
    expect(() => assertGatewayUrl("https://evil.example/gw.php", false)).toThrow(SslCommerzError);
    expect(() => assertGatewayUrl("https://sandbox.sslcommerz.com.evil.example/x", false)).toThrow(SslCommerzError);
    expect(() => assertGatewayUrl("not a url", false)).toThrow(SslCommerzError);
    expect(() => assertGatewayUrl(undefined, false)).toThrow(SslCommerzError);
  });

  it("requires the live host when live mode is on", () => {
    expect(() => assertGatewayUrl("https://sandbox.sslcommerz.com/gw.php", true)).toThrow(SslCommerzError);
    expect(assertGatewayUrl("https://securepay.sslcommerz.com/gw.php", true)).toBe("https://securepay.sslcommerz.com/gw.php");
  });
});

describe("configuration guard", () => {
  it("is disabled when credentials are absent", () => {
    expect(readSslCommerzConfig({ NODE_ENV: "test" } as NodeJS.ProcessEnv)).toBeNull();
  });

  it("refuses live mode outside production", () => {
    expect(() => readSslCommerzConfig({ ...baseEnv, SSLCOMMERZ_IS_LIVE: "true" })).toThrow(/only be enabled in production/);
  });

  it("requires absolute public origins", () => {
    const { ANAN_PUBLIC_API_URL: _omitted, ...withoutApi } = baseEnv;
    expect(() => readSslCommerzConfig(withoutApi)).toThrow(SslCommerzError);
  });

  it("reads a sandbox configuration", () => {
    const config = readSslCommerzConfig(baseEnv);
    expect(config).toMatchObject({ storeId: "testbox", isLive: false, timeoutMs: 12000 });
  });
});

describe("SslCommerzClient", () => {
  const client = new SslCommerzClient();
  const original = { ...process.env };

  beforeEach(() => {
    Object.assign(process.env, baseEnv);
  });

  afterEach(() => {
    process.env = { ...original };
    jest.restoreAllMocks();
  });

  const initInput = {
    tranId: "ANAN123",
    amountPaisa: 123456n,
    successUrl: "https://anan.example/checkout/success?order=o1",
    failUrl: "https://anan.example/checkout/fail?order=o1",
    cancelUrl: "https://anan.example/checkout/cancel?order=o1",
    ipnUrl: "https://api.anan.example/api/v1/payments/sslcommerz/ipn",
    customer: {
      name: "Test Customer",
      email: "c@example.com",
      phone: "01711111111",
      address1: "Dhaka",
      city: "Dhaka",
      postcode: "1000",
      country: "Bangladesh",
    },
    productName: "ANAN order",
    productCategory: "marketplace",
  };

  it("creates a session and returns the validated gateway URL", async () => {
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "SUCCESS",
          sessionkey: "SESSION123",
          GatewayPageURL: "https://sandbox.sslcommerz.com/gwprocess/v4/gw.php?Q=PAY&SESSIONKEY=SESSION123",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const session = await client.init(initInput);

    expect(session).toEqual({
      sessionKey: "SESSION123",
      gatewayUrl: "https://sandbox.sslcommerz.com/gwprocess/v4/gw.php?Q=PAY&SESSIONKEY=SESSION123",
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://sandbox.sslcommerz.com/gwprocess/v4/api.php");
    const body = new URLSearchParams(String((init as RequestInit).body));
    expect(body.get("store_id")).toBe("testbox");
    expect(body.get("total_amount")).toBe("1234.56");
    expect(body.get("currency")).toBe("BDT");
    expect(body.get("tran_id")).toBe("ANAN123");
    expect(body.get("ipn_url")).toBe(initInput.ipnUrl);
  });

  it("fails when the provider refuses the session", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "FAILED", failedreason: "Invalid store" }), { status: 200 }),
    );
    await expect(client.init(initInput)).rejects.toThrow(/Invalid store/);
  });

  it("does not follow a gateway URL outside the configured host", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "SUCCESS", sessionkey: "S", GatewayPageURL: "https://evil.example/pay" }), { status: 200 }),
    );
    await expect(client.init(initInput)).rejects.toThrow(/outside sandbox.sslcommerz.com/);
  });

  it("treats a non-JSON provider response as a retryable failure", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue(new Response("<html>oops</html>", { status: 200 }));
    await expect(client.init(initInput)).rejects.toMatchObject({ retryable: true });
  });

  it("parses a validation response into paisa and risk", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "VALID",
          tran_id: "ANAN123",
          val_id: "V1",
          amount: "1234.56",
          currency: "BDT",
          bank_tran_id: "B1",
          card_brand: "VISA",
          risk_level: "0",
        }),
        { status: 200 },
      ),
    );
    const validation = await client.validate("V1");
    expect(validation).toMatchObject({
      status: "VALID",
      tranId: "ANAN123",
      amountPaisa: 123456n,
      currency: "BDT",
      riskLevel: 0,
    });
  });
});
