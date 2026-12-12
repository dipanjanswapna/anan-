import {
  SslCommerzClient,
  SslCommerzError,
  assertGatewayUrl,
  bdtToPaisa,
  paisaToBdt,
  readSslCommerzConfig,
} from "./sslcommerz.client";

jest.mock("sslcommerz-lts", () => {
  const calls: Array<{ method: string; data: unknown }> = [];
  class FakeSdk {
    static calls = calls;
    constructor(
      public storeId: string,
      public storePassword: string,
      public isLive: boolean,
    ) {}
    async init(data: unknown) {
      calls.push({ method: "init", data });
      return (globalThis as { __sslczInit?: unknown }).__sslczInit;
    }
    async validate(data: unknown) {
      calls.push({ method: "validate", data });
      return (globalThis as { __sslczValidate?: unknown }).__sslczValidate;
    }
    async initiateRefund(data: unknown) {
      calls.push({ method: "initiateRefund", data });
      return (globalThis as { __sslczRefund?: unknown }).__sslczRefund;
    }
    async refundQuery(data: unknown) {
      calls.push({ method: "refundQuery", data });
      return (globalThis as { __sslczRefundQuery?: unknown }).__sslczRefundQuery;
    }
    async transactionQueryByTransactionId(data: unknown) {
      calls.push({ method: "transactionQueryByTransactionId", data });
      return (globalThis as { __sslczTxQuery?: unknown }).__sslczTxQuery;
    }
    async transactionQueryBySessionId(data: unknown) {
      calls.push({ method: "transactionQueryBySessionId", data });
      return (globalThis as { __sslczTxQuery?: unknown }).__sslczTxQuery;
    }
  }
  return { __esModule: true, default: FakeSdk };
});

import FakeSdk from "sslcommerz-lts";

const sdkCalls = (FakeSdk as unknown as { calls: Array<{ method: string; data: unknown }> }).calls;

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

describe("SslCommerzClient via sslcommerz-lts", () => {
  const client = new SslCommerzClient();
  const original = { ...process.env };

  beforeEach(() => {
    Object.assign(process.env, baseEnv);
    sdkCalls.length = 0;
    delete (globalThis as { __sslczInit?: unknown }).__sslczInit;
    delete (globalThis as { __sslczValidate?: unknown }).__sslczValidate;
    delete (globalThis as { __sslczRefund?: unknown }).__sslczRefund;
    delete (globalThis as { __sslczRefundQuery?: unknown }).__sslczRefundQuery;
    delete (globalThis as { __sslczTxQuery?: unknown }).__sslczTxQuery;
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

  it("creates a session through sdk.init and returns the validated gateway URL", async () => {
    (globalThis as { __sslczInit?: unknown }).__sslczInit = {
      status: "SUCCESS",
      sessionkey: "SESSION123",
      GatewayPageURL: "https://sandbox.sslcommerz.com/gwprocess/v4/gw.php?Q=PAY&SESSIONKEY=SESSION123",
    };

    const session = await client.init(initInput);

    expect(session).toEqual({
      sessionKey: "SESSION123",
      gatewayUrl: "https://sandbox.sslcommerz.com/gwprocess/v4/gw.php?Q=PAY&SESSIONKEY=SESSION123",
    });
    expect(sdkCalls).toHaveLength(1);
    expect(sdkCalls[0].method).toBe("init");
    const data = sdkCalls[0].data as Record<string, unknown>;
    expect(data.total_amount).toBe("1234.56");
    expect(data.currency).toBe("BDT");
    expect(data.tran_id).toBe("ANAN123");
    expect(data.ipn_url).toBe(initInput.ipnUrl);
    // Credentials never ride in our data object: the library adds its own.
    expect(data.store_id).toBeUndefined();
    expect(data.store_passwd).toBeUndefined();
  });

  it("fails when the provider refuses the session", async () => {
    (globalThis as { __sslczInit?: unknown }).__sslczInit = { status: "FAILED", failedreason: "Invalid store" };
    await expect(client.init(initInput)).rejects.toThrow(/Invalid store/);
  });

  it("does not follow a gateway URL outside the configured host", async () => {
    (globalThis as { __sslczInit?: unknown }).__sslczInit = {
      status: "SUCCESS",
      sessionkey: "S",
      GatewayPageURL: "https://evil.example/pay",
    };
    await expect(client.init(initInput)).rejects.toThrow(/outside sandbox.sslcommerz.com/);
  });

  it("treats a library network Error (resolved, not thrown) as retryable", async () => {
    (globalThis as { __sslczInit?: unknown }).__sslczInit = new Error("socket hang up");
    await expect(client.init(initInput)).rejects.toMatchObject({ retryable: true });
  });

  it("treats a missing library reply as retryable", async () => {
    await expect(client.init(initInput)).rejects.toMatchObject({ retryable: true });
  });

  it("parses a validation response into paisa and risk", async () => {
    (globalThis as { __sslczValidate?: unknown }).__sslczValidate = {
      status: "VALID",
      tran_id: "ANAN123",
      val_id: "V1",
      amount: "1234.56",
      currency: "BDT",
      bank_tran_id: "B1",
      card_brand: "VISA",
      risk_level: "0",
    };
    const validation = await client.validate("V1");
    expect(validation).toMatchObject({
      status: "VALID",
      tranId: "ANAN123",
      amountPaisa: 123456n,
      currency: "BDT",
      riskLevel: 0,
    });
    expect(sdkCalls[0].method).toBe("validate");
    expect(sdkCalls[0].data).toEqual({ val_id: "V1" });
  });

  it("sends a refund with a stable reference and parses the reply", async () => {
    (globalThis as { __sslczRefund?: unknown }).__sslczRefund = {
      status: "SUCCESS",
      refund_ref_id: "REF9",
    };
    const result = await client.refund({
      bankTranId: "B1",
      amountPaisa: 50000n,
      remarks: "Pre-order PO-1",
      reference: "RADVAN1234567890",
    });
    expect(result).toEqual({ ok: true, reference: "REF9", message: "The gateway accepted the refund." });
    expect(sdkCalls[0].method).toBe("initiateRefund");
    expect(sdkCalls[0].data).toMatchObject({
      refund_amount: "500.00",
      bank_tran_id: "B1",
      refe_id: "RADVAN1234567890",
    });
  });

  it("queries a refund by its provider reference", async () => {
    (globalThis as { __sslczRefundQuery?: unknown }).__sslczRefundQuery = {
      status: "SUCCESS",
      refund_status: "SUCCESS",
      refund_ref_id: "REF9",
      refund_amount: "500.00",
      bank_tran_id: "B1",
    };
    const queried = await client.refundQuery("REF9");
    expect(queried).toMatchObject({ refundStatus: "SUCCESS", amountPaisa: 50000n, bankTranId: "B1" });
    expect(sdkCalls[0].method).toBe("refundQuery");
    expect(sdkCalls[0].data).toEqual({ refund_ref_id: "REF9" });
  });

  it("queries a transaction by tran_id and by session key", async () => {
    (globalThis as { __sslczTxQuery?: unknown }).__sslczTxQuery = {
      status: "VALID",
      tran_id: "ANAN123",
      val_id: "V1",
      amount: "1234.56",
      currency: "BDT",
      bank_tran_id: "B1",
      card_brand: "VISA",
      risk_level: "0",
      sessionkey: "S1",
    };
    const byTran = await client.transactionQueryByTransactionId("ANAN123");
    expect(byTran).toMatchObject({ status: "VALID", tranId: "ANAN123", amountPaisa: 123456n, bankTranId: "B1" });
    const bySession = await client.transactionQueryBySessionId("S1");
    expect(bySession).toMatchObject({ tranId: "ANAN123", sessionKey: "S1" });
    expect(sdkCalls.map((call) => call.method)).toEqual([
      "transactionQueryByTransactionId",
      "transactionQueryBySessionId",
    ]);
  });
});
