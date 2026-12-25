process.env.COURIER_CREDENTIAL_SECRET = "pathao-token-spec-secret";

import { UnauthorizedException } from "@nestjs/common";
import { decryptCredentials, encryptCredentials } from "../seller-courier-crypto";
import { PathaoTokenService, centralScopeKey, sellerScopeKey, type TokenScope } from "./pathao-token.service";

type Row = {
  accountKey: string;
  accessTokenEncrypted: string;
  refreshTokenEncrypted: string;
  expiresAt: Date | null;
  refreshExpiresAt: Date | null;
  lastRefreshedAt: Date | null;
  lastFailedAt: Date | null;
  failureReason: string | null;
  version: number;
};

function encrypted(value: string) {
  return encryptCredentials({ PATHAO_ACCESS_TOKEN: value }).encrypted;
}

function encryptedRefresh(value: string) {
  return encryptCredentials({ PATHAO_REFRESH_TOKEN: value }).encrypted;
}

/**
 * A tiny in-memory stand-in for Prisma. `$transaction` is serialised, which is
 * what the real `SELECT … FOR UPDATE` does for one row: the second caller only
 * starts after the first commits.
 */
function fakePrisma(seed?: Partial<Row>) {
  const rows = new Map<string, Row>();
  if (seed?.accountKey) {
    rows.set(seed.accountKey, {
      accountKey: seed.accountKey,
      accessTokenEncrypted: "",
      refreshTokenEncrypted: "",
      expiresAt: null,
      refreshExpiresAt: null,
      lastRefreshedAt: null,
      lastFailedAt: null,
      failureReason: null,
      version: 0,
      ...seed,
    });
  }
  let chain: Promise<unknown> = Promise.resolve();
  const tx = {
    $queryRaw: async () => [{ id: "locked" }],
    pathaoToken: {
      findUnique: async ({ where }: { where: { accountKey: string } }) => rows.get(where.accountKey) ?? null,
      create: async ({ data }: { data: Partial<Row> }) => {
        const row: Row = {
          accountKey: String(data.accountKey),
          accessTokenEncrypted: "",
          refreshTokenEncrypted: "",
          expiresAt: null,
          refreshExpiresAt: null,
          lastRefreshedAt: null,
          lastFailedAt: null,
          failureReason: null,
          version: 0,
          ...data,
        };
        rows.set(row.accountKey, row);
        return row;
      },
      update: async ({ where, data }: { where: { accountKey: string }; data: Record<string, unknown> }) => {
        const current = rows.get(where.accountKey)!;
        const increment = (data.version as { increment?: number } | undefined)?.increment ?? 0;
        const next: Row = { ...current, ...(data as Partial<Row>), version: current.version + increment };
        rows.set(where.accountKey, next);
        return next;
      },
    },
  };
  const prisma = {
    pathaoToken: { findUnique: async ({ where }: { where: { accountKey: string } }) => rows.get(where.accountKey) ?? null },
    $transaction: <T>(fn: (client: typeof tx) => Promise<T>) => {
      const run = chain.then(() => fn(tx));
      chain = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
  return { prisma, rows };
}

const credentials = encryptCredentials({ PATHAO_USERNAME: "merchant", PATHAO_PASSWORD: "secret" }).encrypted;

function scope(overrides: Partial<TokenScope> = {}): TokenScope {
  return {
    accountKey: "CENTRAL:acc_1",
    accountId: "acc_1",
    environment: "production",
    credentialsEncrypted: credentials,
    ...overrides,
  };
}

function service(options: {
  prisma: unknown;
  refresh?: jest.Mock;
  login?: jest.Mock;
}) {
  const http = {
    refreshToken: options.refresh ?? jest.fn(),
    stores: jest.fn(),
    issueToken: options.login ?? jest.fn(),
  };
  return { tokenService: new PathaoTokenService(options.prisma as never, http as never), http };
}

const freshRefreshReply = {
  ok: true,
  statusCode: 200,
  data: { token_type: "Bearer", api_token: "new-access", refresh_token: "new-refresh", expires_in: 3600, refresh_token_expires_in: 2595600 },
  message: null,
  latencyMs: 12,
};

describe("PathaoTokenService", () => {
  it("reuses a stored token that still has more than a minute", async () => {
    const { prisma } = fakePrisma({
      accountKey: "CENTRAL:acc_1",
      accessTokenEncrypted: encrypted("live-token"),
      expiresAt: new Date(Date.now() + 20 * 60_000),
    });
    const { tokenService, http } = service({ prisma });
    const result = await tokenService.accessToken(scope());
    expect(result.token).toBe("live-token");
    expect(result.health).toBe("VALID");
    expect(http.refreshToken).not.toHaveBeenCalled();
  });

  it("rotates an expired token and stores the new refresh token", async () => {
    const { prisma, rows } = fakePrisma({
      accountKey: "CENTRAL:acc_1",
      accessTokenEncrypted: encrypted("old-access"),
      refreshTokenEncrypted: encryptedRefresh("old-refresh"),
      expiresAt: new Date(Date.now() - 1000),
      refreshExpiresAt: new Date(Date.now() + 20 * 24 * 3600_000),
    });
    const refresh = jest.fn().mockResolvedValue(freshRefreshReply);
    const { tokenService } = service({ prisma, refresh });

    const result = await tokenService.accessToken(scope());

    expect(result.token).toBe("new-access");
    expect(refresh).toHaveBeenCalledWith("https://api-hermes.pathao.com", "old-refresh");
    const row = rows.get("CENTRAL:acc_1")!;
    expect(decryptCredentials(row.refreshTokenEncrypted).PATHAO_REFRESH_TOKEN).toBe("new-refresh");
    expect(row.version).toBe(1);
    expect(row.failureReason).toBeNull();
  });

  it("refreshes once when two workers ask for the same expired account", async () => {
    const { prisma } = fakePrisma({
      accountKey: "CENTRAL:acc_1",
      accessTokenEncrypted: encrypted("old-access"),
      refreshTokenEncrypted: encryptedRefresh("old-refresh"),
      expiresAt: new Date(Date.now() - 1000),
      refreshExpiresAt: new Date(Date.now() + 20 * 24 * 3600_000),
    });
    let calls = 0;
    const refresh = jest.fn(async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 25));
      return freshRefreshReply;
    });
    const { tokenService } = service({ prisma, refresh });

    const [first, second] = await Promise.all([tokenService.accessToken(scope()), tokenService.accessToken(scope())]);

    expect(calls).toBe(1);
    expect(first.token).toBe("new-access");
    expect(second.token).toBe("new-access");
  });

  it("reports a refused refresh as PATHAO_REAUTH_REQUIRED and keeps the failure", async () => {
    const { prisma, rows } = fakePrisma({
      accountKey: "CENTRAL:acc_1",
      accessTokenEncrypted: encrypted("old-access"),
      refreshTokenEncrypted: encryptedRefresh("spent-refresh"),
      expiresAt: new Date(Date.now() - 1000),
      refreshExpiresAt: new Date(Date.now() + 20 * 24 * 3600_000),
    });
    const refresh = jest.fn().mockResolvedValue({ ok: false, statusCode: 401, data: null, message: "Invalid refresh token", latencyMs: 8 });
    const { tokenService } = service({ prisma, refresh });

    await expect(tokenService.accessToken(scope())).rejects.toBeInstanceOf(UnauthorizedException);
    try {
      await tokenService.accessToken(scope());
    } catch (error) {
      expect((error as UnauthorizedException).getResponse()).toMatchObject({ code: "PATHAO_REAUTH_REQUIRED" });
    }
    expect(rows.get("CENTRAL:acc_1")!.failureReason).toContain("refresh");
    const state = await tokenService.state(scope());
    expect(state.health).toBe("REFRESH_FAILED");
  });

  it("signs in with the merchant credentials through the single Pathao client when no refresh token exists", async () => {
    const { prisma, rows } = fakePrisma({ accountKey: "CENTRAL:acc_1" });
    const login = jest.fn().mockResolvedValue({
      ok: true,
      statusCode: 200,
      data: { access_token: "login-access-token", expires_in: 3600 },
      message: null,
      latencyMs: 10,
    });
    const { tokenService, http } = service({ prisma, login });

    const result = await tokenService.accessToken(scope());

    expect(result.token).toBe("login-access-token");
    expect(login).toHaveBeenCalledWith("https://api-hermes.pathao.com", { PATHAO_USERNAME: "merchant", PATHAO_PASSWORD: "secret" });
    expect(http.refreshToken).not.toHaveBeenCalled();
    const row = rows.get("CENTRAL:acc_1")!;
    expect(row.expiresAt!.getTime() - Date.now()).toBeGreaterThan(50 * 60_000);
    expect(row.expiresAt!.getTime() - Date.now()).toBeLessThan(70 * 60_000);
    // Login returned no refresh token, so none is invented.
    expect(row.refreshTokenEncrypted).toBe("");
    expect(decryptCredentials(row.accessTokenEncrypted).PATHAO_ACCESS_TOKEN).toBe("login-access-token");
  });

  it("stores and then rotates a refresh token that the login actually returned", async () => {
    const { prisma, rows } = fakePrisma({ accountKey: "CENTRAL:acc_1" });
    const login = jest.fn().mockResolvedValue({
      ok: true,
      statusCode: 200,
      data: { access_token: "first-access", refresh_token: "first-refresh", expires_in: 3600, refresh_token_expires_in: 864000 },
      message: null,
      latencyMs: 10,
    });
    const first = service({ prisma, login });
    await first.tokenService.accessToken(scope());
    const stored = rows.get("CENTRAL:acc_1")!;
    expect(decryptCredentials(stored.refreshTokenEncrypted).PATHAO_REFRESH_TOKEN).toBe("first-refresh");
    expect(stored.refreshExpiresAt).not.toBeNull();

    // Force expiry; the next call must rotate through the single client, not sign in again.
    stored.expiresAt = new Date(Date.now() - 1000);
    const refresh = jest.fn().mockResolvedValue(freshRefreshReply);
    const second = service({ prisma, refresh, login });
    const result = await second.tokenService.accessToken(scope());
    expect(result.token).toBe("new-access");
    expect(refresh).toHaveBeenCalledWith("https://api-hermes.pathao.com", "first-refresh");
    expect(login).toHaveBeenCalledTimes(1);
  });

  it("reports a failed login as PATHAO_LOGIN_FAILED and sends no credentials to the message", async () => {
    const { prisma, rows } = fakePrisma({ accountKey: "CENTRAL:acc_1" });
    const login = jest.fn().mockResolvedValue({ ok: false, statusCode: 401, data: null, message: "Invalid credentials", latencyMs: 10 });
    const { tokenService } = service({ prisma, login });
    await expect(tokenService.accessToken(scope())).rejects.toMatchObject({
      response: { code: "PATHAO_LOGIN_FAILED" },
    });
    expect(rows.get("CENTRAL:acc_1")!.failureReason).toBe("Invalid credentials");
  });

  it("never shares a token between a central scope and a seller scope", async () => {
    expect(centralScopeKey("abc")).toBe("CENTRAL:abc");
    expect(sellerScopeKey("abc")).toBe("SELLER:abc");
    const { prisma, rows } = fakePrisma({
      accountKey: "CENTRAL:abc",
      accessTokenEncrypted: encrypted("central-token"),
      expiresAt: new Date(Date.now() + 20 * 60_000),
    });
    const login = jest.fn().mockResolvedValue({ ok: true, statusCode: 200, data: { access_token: "seller-token", expires_in: 3600 }, message: null, latencyMs: 10 });
    const { tokenService } = service({ prisma, login });
    const result = await tokenService.accessToken(scope({ accountKey: sellerScopeKey("abc"), accountId: null }));
    expect(result.token).toBe("seller-token");
    expect(rows.get("CENTRAL:abc")!.accessTokenEncrypted).not.toBe(rows.get("SELLER:abc")!.accessTokenEncrypted);
  });
});
