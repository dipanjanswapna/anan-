import { SteadfastHttp } from "./steadfast-http";
import { SteadfastAccountsService } from "./steadfast-accounts.service";
import { encryptCredentials } from "../seller-courier-crypto";

process.env.COURIER_CREDENTIAL_SECRET = "steadfast-spec-secret";
const creds = { STEADFAST_API_KEY: "test-api-key-value", STEADFAST_API_SECRET: "test-secret-value" };

describe("SteadfastHttp with mocked fetch", () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("sends documented headers and no body on ping", async () => {
    const mock = jest.fn().mockResolvedValue(new Response(JSON.stringify({ status: 200, message: "ok" }), { status: 200 }));
    global.fetch = mock as unknown as typeof fetch;
    const http = new SteadfastHttp(1000);
    const result = await http.ping();
    expect(result.ok).toBe(true);
    expect(mock).toHaveBeenCalledTimes(1);
    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://portal.packzy.com/api/v1/ping");
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
  });

  it("sends Api-Key and Secret-Key on balance and never puts a key in an error message", async () => {
    const mock = jest.fn().mockResolvedValue(new Response(JSON.stringify({ message: "Unauthenticated." }), { status: 401 }));
    global.fetch = mock as unknown as typeof fetch;
    const http = new SteadfastHttp(1000);
    const result = await http.balance(creds);
    expect(result.ok).toBe(false);
    expect(result.statusCode).toBe(401);
    expect(result.message).toContain("refused the API key or secret key");
    expect(String(result.message)).not.toContain(creds.STEADFAST_API_KEY);
    expect(String(result.message)).not.toContain(creds.STEADFAST_API_SECRET);
    const [, init] = mock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)["Api-Key"]).toBe(creds.STEADFAST_API_KEY);
    expect((init.headers as Record<string, string>)["Secret-Key"]).toBe(creds.STEADFAST_API_SECRET);
  });

  it("reports rate limit and timeout without echoing headers", async () => {
    global.fetch = jest.fn().mockResolvedValue(new Response(JSON.stringify({ message: "Too many requests" }), { status: 429 })) as unknown as typeof fetch;
    const rate = await new SteadfastHttp(1000).balance(creds);
    expect(rate.message).toContain("rate limit");
    global.fetch = jest.fn().mockRejectedValue(new Error("AbortError")) as unknown as typeof fetch;
    const timeout = await new SteadfastHttp(1000).balance(creds);
    expect(timeout.ok).toBe(false);
    expect(timeout.message).toBe("Steadfast did not answer in time.");
    expect(String(timeout.message)).not.toContain(creds.STEADFAST_API_KEY);
  });
});

describe("SteadfastAccountsService central account", () => {
  it("tests ping then balance and never returns a key value", async () => {
    const encrypted = encryptCredentials(creds);
    const row = {
      id: "acc-1", provider: "STEADFAST", name: "ANAN Steadfast", isCentral: true, isActive: true, isDefault: false,
      credentialsEncrypted: encrypted.encrypted, encryptedFields: encrypted.fields.join(","),
      lastTestedAt: null as Date | null, lastTestError: null as string | null, createdAt: new Date("2026-12-26T10:00:00Z"), updatedAt: new Date("2026-12-26T10:00:00Z"),
    };
    let state = { ...row };
    const prisma = {
      courierAccount: {
        findFirst: jest.fn().mockImplementation(() => Promise.resolve(state)),
        update: jest.fn().mockImplementation((args: { data: { lastTestedAt?: Date; lastTestError?: string | null } }) => {
          state = { ...state, ...args.data };
          return Promise.resolve(state);
        }),
      },
      courierApiHealthLog: { create: jest.fn().mockResolvedValue({}) },
      adminAuditLog: { create: jest.fn().mockResolvedValue({}) },
      $executeRaw: jest.fn(async () => [{ locked: true }]),
      customerSession: {
        findFirst: jest.fn(async () => ({
          id: "session-1",
          userId: "admin-1",
          user: { id: "admin-1", role: "ADMIN", isSuperAdmin: false, adminPermissions: [{ permission: "platform:manage" }] },
        })),
      },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
    };
    const http = { ping: jest.fn().mockResolvedValue({ ok: true, statusCode: 200, data: {}, message: null, latencyMs: 5 }), balance: jest.fn().mockResolvedValue({ ok: true, statusCode: 200, data: {}, message: null, latencyMs: 7 }) };
    const service = new SteadfastAccountsService(prisma as never, http as never);
    const result = await service.test({ userId: "admin-1", sessionId: "session-1" }, "acc-1");
    expect(http.ping).toHaveBeenCalledTimes(1);
    expect(http.balance).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
    expect(result.account.token.health).toBe("OK");
    const text = JSON.stringify(result);
    expect(text).not.toContain(creds.STEADFAST_API_KEY);
    expect(text).not.toContain(creds.STEADFAST_API_SECRET);
    expect(result.account.savedFields).toEqual(["STEADFAST_API_KEY", "STEADFAST_API_SECRET"]);
  });

  it("records FAILED when the balance check rejects the keys", async () => {
    const encrypted = encryptCredentials(creds);
    const row = {
      id: "acc-1", provider: "STEADFAST", name: "ANAN Steadfast", isCentral: true, isActive: true, isDefault: false,
      credentialsEncrypted: encrypted.encrypted, encryptedFields: encrypted.fields.join(","),
      lastTestedAt: null as Date | null, lastTestError: null as string | null, createdAt: new Date("2026-12-26T10:00:00Z"), updatedAt: new Date("2026-12-26T10:00:00Z"),
    };
    let rowState: typeof row = { ...row };
    const prisma = {
      courierAccount: {
        findFirst: jest.fn().mockImplementation(() => Promise.resolve(rowState)),
        update: jest.fn().mockImplementation((args: { data: { lastTestError?: string | null } }) => {
          rowState = { ...rowState, ...args.data };
          return Promise.resolve(rowState);
        }),
      },
      courierApiHealthLog: { create: jest.fn().mockResolvedValue({}) },
      adminAuditLog: { create: jest.fn().mockResolvedValue({}) },
      $executeRaw: jest.fn(async () => [{ locked: true }]),
      customerSession: {
        findFirst: jest.fn(async () => ({
          id: "session-1",
          userId: "admin-1",
          user: { id: "admin-1", role: "ADMIN", isSuperAdmin: false, adminPermissions: [{ permission: "platform:manage" }] },
        })),
      },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
    };
    const http = {
      ping: jest.fn().mockResolvedValue({ ok: true, statusCode: 200, data: {}, message: null, latencyMs: 5 }),
      balance: jest.fn().mockResolvedValue({ ok: false, statusCode: 401, data: null, message: "Steadfast refused the API key or secret key.", latencyMs: 7 }),
    };
    const service = new SteadfastAccountsService(prisma as never, http as never);
    const result = await service.test({ userId: "admin-1", sessionId: "session-1" }, "acc-1");
    expect(result.ok).toBe(false);
    expect(result.account.token.health).toBe("FAILED");
    expect(JSON.stringify(result)).not.toContain(creds.STEADFAST_API_KEY);
  });
});
