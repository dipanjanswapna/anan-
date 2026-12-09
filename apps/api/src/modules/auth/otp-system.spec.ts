import { createServer, type Server } from "node:http";
import { AddressInfo } from "node:net";
import { ConfigService } from "@nestjs/config";
import { ServiceUnavailableException } from "@nestjs/common";
import { DEFAULT_MOCK_FIXED_PHONES, mockFixedCodeApplies, parsePhoneList } from "./mock-otp";
import { isAllowedEndpoint, OtpDeliveryService } from "./otp-delivery.service";
import { resolveOtpProvider } from "./otp-provider";

function delivery(env: Record<string, string | undefined>): OtpDeliveryService {
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  return new OtpDeliveryService(config);
}

async function status(promise: Promise<unknown>): Promise<number | "resolved"> {
  return promise.then(
    () => "resolved" as const,
    (error: unknown) => (error instanceof ServiceUnavailableException ? error.getStatus() : -1),
  );
}

describe("resolveOtpProvider", () => {
  it("uses the mock for free development when nothing is configured", () => {
    expect(resolveOtpProvider({ nodeEnv: "development" })).toBe("mock");
    expect(resolveOtpProvider({ requested: "auto", nodeEnv: "test" })).toBe("mock");
  });

  it("never selects the mock in production", () => {
    expect(resolveOtpProvider({ nodeEnv: "production" })).toBe("none");
    expect(resolveOtpProvider({ requested: "mock", nodeEnv: "production" })).toBe("none");
  });

  it("prefers real credentials over the mock", () => {
    expect(
      resolveOtpProvider({ nodeEnv: "development", apiKey: "k", senderId: "s" }),
    ).toBe("bulksmsbd");
    expect(
      resolveOtpProvider({ requested: "bulksmsbd", nodeEnv: "production", apiKey: "k", senderId: "s" }),
    ).toBe("bulksmsbd");
  });

  it("fails closed when an explicit provider lacks credentials", () => {
    expect(resolveOtpProvider({ requested: "bulksmsbd", nodeEnv: "production" })).toBe("none");
    expect(resolveOtpProvider({ requested: "generic", nodeEnv: "production" })).toBe("none");
    expect(resolveOtpProvider({ requested: "nonsense", nodeEnv: "development" })).toBe("none");
    expect(resolveOtpProvider({ requested: "none", nodeEnv: "development" })).toBe("none");
  });
});

describe("mockFixedCodeApplies", () => {
  const base = {
    provider: "mock" as const,
    nodeEnv: "development",
    phone: "+8801700000000",
    code: "123456",
    fixedCode: "123456",
  };

  it("accepts the fixed code for an allowlisted demo number", () => {
    expect(mockFixedCodeApplies(base)).toBe(true);
    expect(DEFAULT_MOCK_FIXED_PHONES).toContain("+8801700000000");
  });

  it("refuses a non-allowlisted number", () => {
    expect(mockFixedCodeApplies({ ...base, phone: "+8801712345678" })).toBe(false);
  });

  it("refuses a wrong, missing or non-numeric fixed code", () => {
    expect(mockFixedCodeApplies({ ...base, code: "000000" })).toBe(false);
    expect(mockFixedCodeApplies({ ...base, fixedCode: undefined })).toBe(false);
    expect(mockFixedCodeApplies({ ...base, fixedCode: "abcdef" })).toBe(false);
  });

  it("refuses production and every non-mock provider", () => {
    expect(mockFixedCodeApplies({ ...base, nodeEnv: "production" })).toBe(false);
    expect(mockFixedCodeApplies({ ...base, provider: "bulksmsbd" })).toBe(false);
    expect(mockFixedCodeApplies({ ...base, provider: "none" })).toBe(false);
  });

  it("honours a configured allowlist", () => {
    const allowedPhones = parsePhoneList("01712345678, 01812345678");
    expect(mockFixedCodeApplies({ ...base, phone: "+8801712345678", allowedPhones })).toBe(true);
    expect(mockFixedCodeApplies({ ...base, allowedPhones })).toBe(false);
  });
});

describe("OtpDeliveryService", () => {
  let server: Server;
  let url: string;
  let lastBody = "";
  let nextResponse: { status: number; body: string } = { status: 200, body: "{}" };

  beforeAll(async () => {
    server = createServer((request, response) => {
      let raw = "";
      request.on("data", (chunk) => (raw += chunk));
      request.on("end", () => {
        lastBody = raw;
        response.statusCode = nextResponse.status;
        response.setHeader("content-type", "application/json");
        response.end(nextResponse.body);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/smsapi`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("sends nothing and keeps the message in memory in mock mode", async () => {
    const service = delivery({ OTP_PROVIDER: "mock", NODE_ENV: "development" });
    await service.send("+8801700000000", "123456");
    expect(service.isMockActive()).toBe(true);
    expect(service.lastMockMessage("+8801700000000")?.message).toContain("123456");
    expect(service.lastMockMessage("+8801712345678")).toBeUndefined();
  });

  it("answers 503 when nothing is configured in production", async () => {
    const service = delivery({ OTP_PROVIDER: "auto", NODE_ENV: "production" });
    expect(service.isConfigured()).toBe(false);
    expect(await status(service.send("+8801700000000", "123456"))).toBe(503);
  });

  it("posts the documented BulkSMSBD form and treats 202 as accepted", async () => {
    nextResponse = { status: 200, body: JSON.stringify({ response_code: 202, success_message: "SMS Submitted Successfully" }) };
    const service = delivery({
      OTP_PROVIDER: "bulksmsbd",
      BULKSMSBD_API_KEY: "test-key",
      BULKSMSBD_SENDER_ID: "ANAN",
      BULKSMSBD_API_URL: url,
      NODE_ENV: "development",
    });
    await service.send("+8801700000000", "654321");
    const params = new URLSearchParams(lastBody);
    expect(params.get("api_key")).toBe("test-key");
    expect(params.get("senderid")).toBe("ANAN");
    expect(params.get("type")).toBe("text");
    expect(params.get("number")).toBe("8801700000000");
    expect(params.get("message")).toContain("654321");
  });

  it("converts local numbers and keeps E.164 digits", () => {
    const service = delivery({ OTP_PROVIDER: "bulksmsbd", BULKSMSBD_API_KEY: "k", BULKSMSBD_SENDER_ID: "s" });
    expect(service.toBulkSmsBdNumber("01700000000")).toBe("8801700000000");
    expect(service.toBulkSmsBdNumber("+8801700000000")).toBe("8801700000000");
    expect(service.toBulkSmsBdNumber("008801700000000")).toBe("8801700000000");
  });

  it.each([1001, 1002, 1007, 1032, 9999])("answers 503 when the gateway returns %i", async (code) => {
    nextResponse = { status: 200, body: JSON.stringify({ response_code: code, error_message: "rejected" }) };
    const service = delivery({
      OTP_PROVIDER: "bulksmsbd",
      BULKSMSBD_API_KEY: "test-key",
      BULKSMSBD_SENDER_ID: "ANAN",
      BULKSMSBD_API_URL: url,
    });
    expect(await status(service.send("+8801700000000", "123456"))).toBe(503);
  });

  it("answers 503 on an HTTP error and on a non-JSON body", async () => {
    const service = delivery({
      OTP_PROVIDER: "bulksmsbd",
      BULKSMSBD_API_KEY: "test-key",
      BULKSMSBD_SENDER_ID: "ANAN",
      BULKSMSBD_API_URL: url,
    });
    nextResponse = { status: 500, body: "{}" };
    expect(await status(service.send("+8801700000000", "123456"))).toBe(503);
    nextResponse = { status: 200, body: "not json" };
    expect(await status(service.send("+8801700000000", "123456"))).toBe(503);
  });

  it("refuses a plain-HTTP BulkSMSBD endpoint", async () => {
    const service = delivery({
      OTP_PROVIDER: "bulksmsbd",
      BULKSMSBD_API_KEY: "k",
      BULKSMSBD_SENDER_ID: "s",
      BULKSMSBD_API_URL: "http://bulksmsbd.net/api/smsapi",
    });
    expect(await status(service.send("+8801700000000", "123456"))).toBe(503);
    expect(isAllowedEndpoint("https://bulksmsbd.net/api/smsapi", "production")).toBe(true);
    expect(isAllowedEndpoint("http://bulksmsbd.net/api/smsapi", "development")).toBe(false);
    expect(isAllowedEndpoint("http://127.0.0.1:9999/api/smsapi", "development")).toBe(true);
    expect(isAllowedEndpoint("http://127.0.0.1:9999/api/smsapi", "production")).toBe(false);
  });

  it("falls back to the generic JSON adapter when BulkSMSBD is not configured", async () => {
    nextResponse = { status: 200, body: "{}" };
    const service = delivery({
      OTP_PROVIDER: "auto",
      OTP_DELIVERY_URL: url,
      OTP_DELIVERY_TOKEN: "token",
      NODE_ENV: "development",
    });
    await service.send("+8801700000000", "123456");
    expect(JSON.parse(lastBody)).toEqual({
      to: "+8801700000000",
      message: "Your ANAN verification code is 123456. It expires in 5 minutes.",
    });
  });
});
