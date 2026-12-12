import {
  BkashClient,
  BkashError,
  bkashGatewayUrl,
  readBkashConfig,
} from "./bkash.client";

jest.mock("bkash-payment-gateway", () => {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  class FakeGateway {
    static calls = calls;
    constructor(public config: unknown) {}
    async createPayment(data: unknown) {
      calls.push({ method: "createPayment", args: [data] });
      return (globalThis as { __bkashCreate?: unknown }).__bkashCreate;
    }
    async executePayment(paymentId: string) {
      calls.push({ method: "executePayment", args: [paymentId] });
      return (globalThis as { __bkashExecute?: unknown }).__bkashExecute;
    }
    async queryPayment(paymentId: string) {
      calls.push({ method: "queryPayment", args: [paymentId] });
      return (globalThis as { __bkashQuery?: unknown }).__bkashQuery;
    }
    async searchTransaction(trxId: string) {
      calls.push({ method: "searchTransaction", args: [trxId] });
      return (globalThis as { __bkashSearch?: unknown }).__bkashSearch;
    }
    async refundTransaction(data: unknown) {
      calls.push({ method: "refundTransaction", args: [data] });
      return (globalThis as { __bkashRefund?: unknown }).__bkashRefund;
    }
    async refundStatus(trxId: string, paymentId: string) {
      calls.push({ method: "refundStatus", args: [trxId, paymentId] });
      return (globalThis as { __bkashRefundStatus?: unknown }).__bkashRefundStatus;
    }
  }
  return { __esModule: true, BkashGateway: FakeGateway, default: FakeGateway };
});

import { BkashGateway } from "bkash-payment-gateway";

const sdkCalls = (BkashGateway as unknown as { calls: Array<{ method: string; args: unknown[] }> }).calls;

const sandboxEnv = {
  BKASH_API_KEY: "k",
  BKASH_API_SECRET: "s",
  BKASH_USERNAME: "u",
  BKASH_PASSWORD: "p",
  ANAN_PUBLIC_WEB_URL: "https://anan.example",
  ANAN_PUBLIC_API_URL: "https://api.anan.example",
  NODE_ENV: "development",
} as NodeJS.ProcessEnv;

beforeEach(() => {
  sdkCalls.length = 0;
  const g = globalThis as Record<string, unknown>;
  delete g.__bkashCreate;
  delete g.__bkashExecute;
  delete g.__bkashQuery;
  delete g.__bkashSearch;
  delete g.__bkashRefund;
  delete g.__bkashRefundStatus;
});

function withEnv(overrides: NodeJS.ProcessEnv, run: () => Promise<void> | void) {
  const saved = { ...process.env };
  Object.assign(process.env, { ...saved, ...overrides });
  const restore = () => {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  };
  try {
    const out = run();
    if (out instanceof Promise) return out.finally(restore);
    restore();
    return undefined;
  } catch (error) {
    restore();
    throw error;
  }
}

describe("readBkashConfig", () => {
  it("stays unconfigured when any merchant credential is missing", () => {
    expect(readBkashConfig({ ...sandboxEnv, BKASH_PASSWORD: "" })).toBeNull();
    expect(readBkashConfig({})).toBeNull();
  });

  it("defaults to the sandbox host", () => {
    const config = readBkashConfig(sandboxEnv);
    expect(config?.baseURL).toContain("checkout.sandbox.bka.sh");
    expect(config?.isLive).toBe(false);
  });

  it("rejects live mode outside production", () => {
    expect(() => readBkashConfig({ ...sandboxEnv, BKASH_IS_LIVE: "true" })).toThrow(BkashError);
  });

  it("pins the host: any other base URL is a configuration error", () => {
    expect(() => readBkashConfig({ ...sandboxEnv, BKASH_BASE_URL: "https://evil.example.com/v1" })).toThrow(/checkout\.sandbox\.bka\.sh/);
    expect(() => readBkashConfig({ ...sandboxEnv, BKASH_BASE_URL: "http://checkout.sandbox.bka.sh/v1" })).toThrow(BkashError);
  });

  it("refuses to start without public URLs", () => {
    expect(() => readBkashConfig({ ...sandboxEnv, ANAN_PUBLIC_API_URL: "" })).toThrow(/ANAN_PUBLIC_API_URL/);
  });

  it("clamps the timeout into range", () => {
    expect(readBkashConfig({ ...sandboxEnv, BKASH_API_TIMEOUT_MS: "999999" })?.timeoutMs).toBe(60000);
    expect(readBkashConfig({ ...sandboxEnv, BKASH_API_TIMEOUT_MS: "nope" })?.timeoutMs).toBe(15000);
  });
});

describe("bkashGatewayUrl", () => {
  it("builds the hosted page URL on the pinned host", () => {
    const url = bkashGatewayUrl("https://checkout.sandbox.bka.sh/v1.2.0-beta", "PAY123");
    expect(new URL(url).hostname).toBe("checkout.sandbox.bka.sh");
    expect(new URL(url).searchParams.get("paymentID")).toBe("PAY123");
  });
});

describe("BkashClient", () => {
  it("creates a payment in taka and returns the hosted URL", async () => {
    (globalThis as { __bkashCreate?: unknown }).__bkashCreate = {
      paymentID: "PAY123",
      transactionStatus: "INITIATED",
      amount: "1234.56",
      currency: "BDT",
      merchantInvoiceNumber: "ANAN123",
    };
    await withEnv(sandboxEnv, async () => {
      const created = await new BkashClient().createPayment({ tranId: "ANAN123", amountPaisa: 123456n });
      expect(created.paymentId).toBe("PAY123");
      expect(new URL(created.gatewayUrl).searchParams.get("paymentID")).toBe("PAY123");
      expect(sdkCalls[0]).toMatchObject({ method: "createPayment", args: [{ amount: 1234.56, orderID: "ANAN123", intent: "sale" }] });
    });
  });

  it("executes and parses exact paisa from the decimal amount", async () => {
    (globalThis as { __bkashExecute?: unknown }).__bkashExecute = {
      paymentID: "PAY123",
      transactionStatus: "Completed",
      trxID: "TRX9",
      amount: "1234.56",
      currency: "BDT",
      merchantInvoiceNumber: "ANAN123",
    };
    await withEnv(sandboxEnv, async () => {
      const executed = await new BkashClient().executePayment("PAY123");
      expect(executed).toMatchObject({ transactionStatus: "COMPLETED", trxId: "TRX9", merchantInvoiceNumber: "ANAN123", amountPaisa: 123456n, currency: "BDT" });
    });
  });

  it("falls back to query when execute fails (library timeout path)", async () => {
    const g = globalThis as Record<string, unknown>;
    g.__bkashExecute = new Error("Timeout of 30 Seconds Exceeded While Executing Payment, Please Query the Payment");
    g.__bkashQuery = {
      paymentId: "PAY123",
      transactionStatus: "COMPLETED",
      trxID: "TRX9",
      amount: "1234.56",
      currency: "BDT",
      merchantInvoiceNumber: "ANAN123",
    };
    await withEnv(sandboxEnv, async () => {
      const executed = await new BkashClient().executePayment("PAY123");
      expect(executed.transactionStatus).toBe("COMPLETED");
      expect(sdkCalls.map((c) => c.method)).toEqual(["executePayment", "queryPayment"]);
    });
  });

  it("searches by trx ID and reads refund status", async () => {
    const g = globalThis as Record<string, unknown>;
    g.__bkashSearch = { paymentID: "PAY123", transactionStatus: "COMPLETED", trxID: "TRX9", amount: "10.00", currency: "BDT" };
    g.__bkashRefundStatus = { transactionStatus: "COMPLETED", refundTrxID: "R1", amount: "10.00", currency: "BDT" };
    await withEnv(sandboxEnv, async () => {
      const client = new BkashClient();
      await expect(client.searchTransaction("TRX9")).resolves.toMatchObject({ transactionStatus: "COMPLETED", trxId: "TRX9", amountPaisa: 1000n });
      await expect(client.refundStatus("TRX9", "PAY123")).resolves.toMatchObject({ transactionStatus: "COMPLETED", refundTrxId: "R1", amountPaisa: 1000n });
      expect(sdkCalls.map((c) => c.method)).toEqual(["searchTransaction", "refundStatus"]);
    });
  });

  it("refunds with the exact taka string and reports completion", async () => {
    (globalThis as { __bkashRefund?: unknown }).__bkashRefund = {
      transactionStatus: "Completed",
      refundTrxID: "R1",
      originalTrxID: "TRX9",
      amount: "25.69",
      charge: "0.00",
    };
    await withEnv(sandboxEnv, async () => {
      const result = await new BkashClient().refundTransaction({ paymentId: "PAY123", trxId: "TRX9", amountPaisa: 2569n, sku: "ANAN123" });
      expect(result).toMatchObject({ ok: true, refundTrxId: "R1" });
      expect(sdkCalls[0].args[0]).toMatchObject({ paymentID: "PAY123", amount: "25.69", trxID: "TRX9", sku: "ANAN123" });
    });
  });

  it("never reports success when the library resolves with an Error", async () => {
    (globalThis as { __bkashQuery?: unknown }).__bkashQuery = new Error("network down");
    await withEnv(sandboxEnv, async () => {
      await expect(new BkashClient().queryPayment("PAY123")).rejects.toThrow(/could not be reached/);
    });
  });
});
