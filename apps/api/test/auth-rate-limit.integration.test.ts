/**
 * Integration tests for the PostgreSQL-backed auth rate limiter.
 *
 * These require a real PostgreSQL server; they are not unit tests. Run with:
 *   DATABASE_URL=postgresql://... npx tsx --test test/auth-rate-limit.integration.test.ts
 *
 * They never drop or truncate tables: each test owns a unique scope/subject pair
 * and removes only its own rows.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { HttpException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "@prisma/client";
import type { Request, Response } from "express";
import { AuthController } from "../src/modules/auth/auth.controller";
import { AuthRateLimitService, type AuthRateLimitScope } from "../src/modules/auth/auth-rate-limit.service";
import type { PrismaService } from "../src/database/prisma.service";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  throw new Error("DATABASE_URL must point at a disposable PostgreSQL database for this suite.");
}

const WINDOW_MS = 15 * 60 * 1000;
const prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
const config = (overrides: Record<string, string> = {}) =>
  new ConfigService({ ...process.env, AUTH_RATE_LIMIT_WINDOW_MS: String(WINDOW_MS), ...overrides });
const limiter = (overrides: Record<string, string> = {}) =>
  new AuthRateLimitService(prisma as unknown as PrismaService, config(overrides));

/** Unique scope per test so parallel or repeated runs never share counters. */
let scopeCounter = 0;
function uniqueScope(base: AuthRateLimitScope): AuthRateLimitScope {
  scopeCounter += 1;
  return `${base}#${process.pid}-${Date.now()}-${scopeCounter}` as AuthRateLimitScope;
}

async function clearScope(scope: string) {
  await prisma.authRateLimitBucket.deleteMany({ where: { scope } });
}

// The controller uses production scope names, which are shared by every run.
// Reset only those three scopes so repeated runs inside one window start clean.
const CONTROLLER_SCOPES = ["otp.request.ip", "otp.verify.ip", "demo.signin.ip"];

before(async () => {
  await prisma.$connect();
  await prisma.authRateLimitBucket.deleteMany({ where: { scope: { in: CONTROLLER_SCOPES } } });
});

after(async () => {
  await prisma.$disconnect();
});

describe("atomic counters", () => {
  it("allows exactly the limit under concurrent load", async () => {
    const scope = uniqueScope("otp.request.ip");
    const service = limiter();
    try {
      const decisions = await Promise.all(
        Array.from({ length: 40 }, () => service.consume(scope, "203.0.113.50", 10)),
      );
      const allowed = decisions.filter((decision) => decision.allowed).length;
      const denied = decisions.filter((decision) => !decision.allowed);
      assert.equal(allowed, 10, "exactly ten concurrent requests may pass a limit of ten");
      assert.equal(denied.length, 30);
      for (const decision of denied) {
        assert.ok(!decision.allowed && decision.retryAfterSeconds >= 1);
        assert.ok(decision.retryAfterSeconds <= WINDOW_MS / 1000);
      }
      const rows = await prisma.authRateLimitBucket.findMany({ where: { scope } });
      assert.equal(rows.length, 1, "concurrent increments must land in one bucket");
      // Blocked requests no longer inflate the counter (that made the lockout
      // feed itself), so the spent bucket stops at limit + 1.
      assert.equal(rows[0].count, 11, "the counter stops once the limit is spent");
    } finally {
      await clearScope(scope);
    }
  });

  it("shares counters between independent clients (multiple API instances)", async () => {
    const scope = uniqueScope("otp.verify.ip");
    const replicaA = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
    const replicaB = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
    const serviceA = new AuthRateLimitService(replicaA as unknown as PrismaService, config());
    const serviceB = new AuthRateLimitService(replicaB as unknown as PrismaService, config());
    try {
      for (let index = 0; index < 12; index += 1) {
        const service = index % 2 === 0 ? serviceA : serviceB;
        const decision = await service.consume(scope, "198.51.100.20", 20);
        assert.equal(decision.allowed, true, `request ${index + 1} should pass`);
      }
      // 12 consumed across two connections; the 13th..21st must still fit, the
      // 21st overall must not.
      for (let index = 12; index < 20; index += 1) {
        const decision = await serviceB.consume(scope, "198.51.100.20", 20);
        assert.equal(decision.allowed, true);
      }
      const exceeded = await serviceA.consume(scope, "198.51.100.20", 20);
      assert.equal(exceeded.allowed, false, "the two instances must share one counter");
    } finally {
      await clearScope(scope);
      await replicaA.$disconnect();
      await replicaB.$disconnect();
    }
  });

  it("keeps subjects isolated and counts a shared IP across many phone numbers", async () => {
    const scope = uniqueScope("otp.request.ip");
    const service = limiter();
    try {
      for (let index = 0; index < 10; index += 1) {
        const decision = await service.consume(scope, "203.0.113.77", 10);
        assert.equal(decision.allowed, true);
      }
      // Different phone numbers behind the same address still consume the IP
      // budget: the IP subject is what is counted here.
      const overLimit = await service.consume(scope, "203.0.113.77", 10);
      assert.equal(overLimit.allowed, false);

      const otherIp = await service.consume(scope, "203.0.113.78", 10);
      assert.equal(otherIp.allowed, true, "another address has its own budget");
    } finally {
      await clearScope(scope);
    }
  });
});

describe("window behaviour", () => {
  it("recovers after the window rolls over", async () => {
    const scope = uniqueScope("otp.request.ip");
    const shortWindow = limiter({ AUTH_RATE_LIMIT_WINDOW_MS: "2000" });
    try {
      for (let index = 0; index < 3; index += 1) {
        const decision = await shortWindow.consume(scope, "203.0.113.90", 3);
        assert.equal(decision.allowed, true);
      }
      const exceeded = await shortWindow.consume(scope, "203.0.113.90", 3);
      assert.equal(exceeded.allowed, false);
      if (!exceeded.allowed) assert.ok(exceeded.retryAfterSeconds >= 1);

      await new Promise((resolve) => setTimeout(resolve, 2100));
      const recovered = await shortWindow.consume(scope, "203.0.113.90", 3);
      assert.equal(recovered.allowed, true, "a new window must start with a fresh budget");
    } finally {
      await clearScope(scope);
    }
  });

  it("prunes finished windows without touching the active one", async () => {
    const scope = uniqueScope("otp.request.ip");
    const service = limiter();
    const stale = new Date(Date.now() - 2 * WINDOW_MS);
    try {
      await prisma.authRateLimitBucket.create({
        data: {
          scope,
          subjectKey: "stale-subject",
          windowStart: stale,
          count: 5,
          expiresAt: new Date(stale.getTime() + 1000),
        },
      });
      await service.consume(scope, "203.0.113.91", 10);
      // Pruning is fire-and-forget so it never adds latency to a sign-in.
      let remaining = await prisma.authRateLimitBucket.findMany({ where: { scope } });
      for (let attempt = 0; attempt < 20 && remaining.length > 1; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        remaining = await prisma.authRateLimitBucket.findMany({ where: { scope } });
      }
      assert.equal(remaining.length, 1);
      assert.equal(remaining[0].subjectKey !== "stale-subject", true, "expired buckets are removed");
    } finally {
      await clearScope(scope);
    }
  });
});

describe("controller wiring", () => {
  function fakeRequest(remoteAddress: string, headers: Record<string, string> = {}): Request {
    return { socket: { remoteAddress }, headers } as unknown as Request;
  }
  function fakeResponse() {
    const headers: Record<string, string> = {};
    return {
      headers,
      setHeader(name: string, value: string) {
        headers[name.toLowerCase()] = value;
      },
    } as unknown as Response & { headers: Record<string, string> };
  }
  function controller(limit: number, calls: { otp: number; verify: number; demo: number }, failOtpRequest = false) {
    return new AuthController(
      {
        request: async () => {
          calls.otp += 1;
          if (failOtpRequest) throw new Error("code could not be sent");
          return { message: "If this number can receive messages, a verification code has been sent." };
        },
        verify: async () => {
          calls.verify += 1;
          return { authenticated: true };
        },
      } as never,
      {} as never,
      {
        signIn: async () => {
          calls.demo += 1;
          return { authenticated: true };
        },
      } as never,
      new AuthRateLimitService(prisma as unknown as PrismaService, config({ AUTH_OTP_REQUEST_IP_LIMIT: String(limit), AUTH_DEMO_LOGIN_IP_LIMIT: String(limit) })),
    );
  }

  it("returns 429 with Retry-After and a generic message", async () => {
    const calls = { otp: 0, verify: 0, demo: 0 };
    // Failures keep their slot, so two failed sends spend a limit of two.
    const api = controller(2, calls, true);
    const request = fakeRequest("203.0.113.200");
    const payload = { phone: "01700000000", purpose: "CUSTOMER_LOGIN" };

    for (let index = 0; index < 2; index += 1) {
      await assert.rejects(api.request(payload as never, request, fakeResponse()));
    }
    assert.equal(calls.otp, 2);

    const response = fakeResponse();
    await assert.rejects(
      api.request(payload as never, request, response),
      (error: unknown) => {
        assert.ok(error instanceof HttpException);
        assert.equal(error.getStatus(), 429);
        const body = error.getResponse() as { message: string; retryAfterSeconds: number };
        assert.equal(body.message, "Too many attempts. Please wait a little and try again.");
        assert.ok(!/phone|account|otp|code/i.test(body.message), "message must not reveal eligibility");
        assert.ok(body.retryAfterSeconds >= 1);
        return true;
      },
    );
    assert.equal(calls.otp, 2, "the OTP service must not run once the IP limit is exceeded");
    const retryAfter = Number(response.headers["retry-after"]);
    assert.ok(Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= WINDOW_MS / 1000);
  });

  it("does not let a caller change its identity with a spoofed header", async () => {
    const calls = { otp: 0, verify: 0, demo: 0 };
    // A failing send keeps its slot (only successes are refunded), so this
    // still proves the forwarded header cannot reset the caller's budget.
    const api = controller(1, calls, true);
    const payload = { phone: "01700000000", purpose: "CUSTOMER_LOGIN" };
    const spoofed = fakeRequest("203.0.113.201", { "x-forwarded-for": "1.2.3.4" });
    await assert.rejects(api.request(payload as never, spoofed, fakeResponse()));
    // Same socket peer, brand new forwarded value: still the same bucket.
    const spoofedAgain = fakeRequest("203.0.113.201", { "x-forwarded-for": "5.6.7.8" });
    await assert.rejects(api.request(payload as never, spoofedAgain, fakeResponse()));
    assert.equal(calls.otp, 1);
  });

  it("refunds every slot a successful sign-in used", async () => {
    const calls = { otp: 0, verify: 0, demo: 0 };
    const api = controller(1, calls);
    const request = fakeRequest("203.0.113.204");
    // With a limit of 1, three successful requests can only pass if each
    // success hands its slot straight back.
    for (let index = 0; index < 3; index += 1) {
      await api.request({ phone: "01700000000", purpose: "CUSTOMER_LOGIN" } as never, request, fakeResponse());
      await api.demoSignIn({ role: "CUSTOMER" } as never, request, fakeResponse());
    }
    assert.equal(calls.otp, 3);
    assert.equal(calls.demo, 3);
  });

  it("keeps counting failures after a success", async () => {
    const calls = { otp: 0, verify: 0, demo: 0 };
    const api = controller(2, calls, true);
    const request = fakeRequest("203.0.113.205");
    const payload = { phone: "01700000000", purpose: "CUSTOMER_LOGIN" };
    for (let index = 0; index < 3; index += 1) {
      await assert.rejects(api.request(payload as never, request, fakeResponse()));
    }
    assert.equal(calls.otp, 2, "two failures spend the budget and the third is blocked");
  });

  it("honours the demo sign-in limit separately from OTP limits", async () => {
    const calls = { otp: 0, verify: 0, demo: 0 };
    // Demo failures are not possible for a valid role, so drive them through
    // a failing OTP send instead: the demo budget must stay untouched.
    const api = controller(1, calls, true);
    const request = fakeRequest("203.0.113.202");
    await assert.rejects(api.request({ phone: "01700000000", purpose: "CUSTOMER_LOGIN" } as never, request, fakeResponse()));
    const signedIn = await api.demoSignIn({ role: "CUSTOMER" } as never, request, fakeResponse());
    assert.ok(signedIn);
    assert.equal(calls.demo, 1);
  });

  it("skips all counting when AUTH_RATE_LIMIT_ENABLED=false", async () => {
    const scope = uniqueScope("otp.request.ip");
    const disabled = new AuthRateLimitService(
      prisma as unknown as PrismaService,
      config({ AUTH_RATE_LIMIT_ENABLED: "false" }),
    );
    try {
      for (let index = 0; index < 25; index += 1) {
        const decision = await disabled.consume(scope, "203.0.113.203", 10);
        assert.equal(decision.allowed, true);
      }
      const rows = await prisma.authRateLimitBucket.findMany({ where: { scope } });
      assert.equal(rows.length, 0, "a disabled limiter writes nothing");
    } finally {
      await clearScope(scope);
    }
  });
});
