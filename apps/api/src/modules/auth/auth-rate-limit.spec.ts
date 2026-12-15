import type { ConfigService } from "@nestjs/config";
import { AuthRateLimitService } from "./auth-rate-limit.service";
import type { PrismaService } from "../../database/prisma.service";

type QueryCall = { sql: string; values: unknown[] };

function makeService(options: {
  returnedCount?: number;
  queryError?: Error;
  config?: Record<string, string>;
}) {
  const calls: QueryCall[] = [];
  const findUnique = jest.fn(() => {
    throw new Error("consume must not run a separate SELECT before the counter update");
  });
  const deleteMany = jest.fn(() => Promise.resolve({ count: 0 }));
  const queryRaw = jest.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    calls.push({ sql: strings.join("?"), values });
    if (options.queryError) throw options.queryError;
    return [{ count: options.returnedCount ?? 1 }];
  });
  const prisma = {
    authRateLimitBucket: { findUnique, deleteMany },
    $queryRaw: queryRaw,
  } as unknown as PrismaService;
  // Plain stub: the local `.env` can set AUTH_RATE_LIMIT_ENABLED=false and
  // ConfigService lets process.env win over constructor values.
  const values: Record<string, string> = {
    AUTH_RATE_LIMIT_ENABLED: "true",
    AUTH_RATE_LIMIT_WINDOW_MS: "900000",
    ...(options.config ?? {}),
  };
  const config = { get: (key: string) => values[key] } as unknown as ConfigService;
  const service = new AuthRateLimitService(prisma, config);
  return { service, calls, queryRaw, findUnique };
}

describe("AuthRateLimitService.consume database work (KI-075)", () => {
  it("checks and increments the counter in one statement, with no extra SELECT", async () => {
    const { service, calls, queryRaw, findUnique } = makeService({ returnedCount: 1 });
    const decision = await service.consume("otp.request.ip", "203.0.113.10", 10);
    expect(decision).toEqual({ allowed: true, remaining: 9 });
    expect(findUnique).not.toHaveBeenCalled();
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(calls[0].sql).toContain("ON CONFLICT");
    expect(calls[0].sql).toContain("CASE");
    expect(calls[0].sql).toContain("LEAST");
  });

  it("returns remaining slots from the single returned count", async () => {
    const { service, queryRaw } = makeService({ returnedCount: 4 });
    const decision = await service.consume("otp.request.ip", "203.0.113.11", 10);
    expect(decision).toEqual({ allowed: true, remaining: 6 });
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it("denies a spent bucket without calling another query", async () => {
    const { service, queryRaw } = makeService({ returnedCount: 11 });
    const decision = await service.consume("otp.request.ip", "203.0.113.12", 10);
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) expect(decision.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it("caps a spent bucket in SQL instead of incrementing it again", async () => {
    const { service, calls } = makeService({ returnedCount: 11 });
    await service.consume("otp.request.ip", "203.0.113.13", 10);
    expect(calls[0].sql).toMatch(/WHEN "AuthRateLimitBucket"\."count" > \?/);
    expect(calls[0].sql).toMatch(/THEN "AuthRateLimitBucket"\."count"/);
  });

  it("fails open when the single statement throws", async () => {
    const { service, queryRaw } = makeService({ queryError: new Error("database down") });
    const decision = await service.consume("otp.request.ip", "203.0.113.14", 10);
    expect(decision).toEqual({ allowed: true, remaining: 0 });
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it("makes no query when the limiter is disabled", async () => {
    const { service, queryRaw } = makeService({ config: { AUTH_RATE_LIMIT_ENABLED: "false" } });
    const decision = await service.consume("otp.request.ip", "203.0.113.15", 10);
    expect(decision.allowed).toBe(true);
    expect(queryRaw).not.toHaveBeenCalled();
  });
});
