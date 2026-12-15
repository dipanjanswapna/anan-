import type { NextFunction, Request, Response } from "express";
import { createApiRateLimitMiddleware, LocalIpRateLimiter } from "./api-rate-limit";

const WINDOW_MS = 15 * 60 * 1000;

function fakeRequest(path: string, remoteAddress = "203.0.113.30"): Request {
  return { path, socket: { remoteAddress }, headers: {} } as unknown as Request;
}

function fakeResponse() {
  const headers: Record<string, string> = {};
  const response = {
    statusCode: 200,
    body: undefined as unknown,
    headers,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
    status(code: number) {
      response.statusCode = code;
      return response;
    },
    json(payload: unknown) {
      response.body = payload;
      return response;
    },
  };
  return response;
}

describe("global API rate-limit middleware (KI-075)", () => {
  it("limits general API requests in memory without a database dependency", () => {
    const limiter = new LocalIpRateLimiter();
    const middleware = createApiRateLimitMiddleware({
      limiter,
      resolveIp: () => "203.0.113.30",
      windowMs: WINDOW_MS,
      authLimit: 20,
      generalLimit: 2,
      now: () => 1_000_000,
    });

    for (let index = 0; index < 2; index += 1) {
      const next = jest.fn();
      middleware(fakeRequest("/api/v1/products"), fakeResponse() as unknown as Response, next as NextFunction);
      expect(next).toHaveBeenCalledTimes(1);
    }

    const next = jest.fn();
    const response = fakeResponse();
    middleware(fakeRequest("/api/v1/products"), response as unknown as Response, next as NextFunction);
    expect(next).not.toHaveBeenCalled();
    expect(response.statusCode).toBe(429);
    expect(response.headers["retry-after"]).toBeDefined();
    expect(Number(response.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    expect(response.body).toEqual({
      message: "Too many requests. Please try again later.",
      retryAfterSeconds: expect.any(Number),
    });
  });

  it("keeps auth routes on their own budget", () => {
    const limiter = new LocalIpRateLimiter();
    const middleware = createApiRateLimitMiddleware({
      limiter,
      resolveIp: () => "203.0.113.31",
      windowMs: WINDOW_MS,
      authLimit: 1,
      generalLimit: 5,
    });
    const next = jest.fn();
    middleware(fakeRequest("/api/v1/auth/login"), fakeResponse() as unknown as Response, next as NextFunction);
    middleware(fakeRequest("/api/v1/products"), fakeResponse() as unknown as Response, next as NextFunction);
    expect(next).toHaveBeenCalledTimes(2);
    middleware(fakeRequest("/api/v1/auth/login"), fakeResponse() as unknown as Response, next as NextFunction);
    expect(next).toHaveBeenCalledTimes(2);
  });

  it("recovers after the window rolls over", () => {
    let now = 0;
    const limiter = new LocalIpRateLimiter();
    const middleware = createApiRateLimitMiddleware({
      limiter,
      resolveIp: () => "203.0.113.32",
      windowMs: WINDOW_MS,
      authLimit: 1,
      generalLimit: 1,
      now: () => now,
    });
    const next = jest.fn();
    middleware(fakeRequest("/api/v1/products"), fakeResponse() as unknown as Response, next as NextFunction);
    middleware(fakeRequest("/api/v1/products"), fakeResponse() as unknown as Response, next as NextFunction);
    expect(next).toHaveBeenCalledTimes(1);
    now = WINDOW_MS;
    middleware(fakeRequest("/api/v1/products"), fakeResponse() as unknown as Response, next as NextFunction);
    expect(next).toHaveBeenCalledTimes(2);
  });

  it("does not increment a spent bucket on retries", () => {
    const limiter = new LocalIpRateLimiter();
    const middleware = createApiRateLimitMiddleware({
      limiter,
      resolveIp: () => "203.0.113.33",
      windowMs: WINDOW_MS,
      authLimit: 1,
      generalLimit: 1,
      now: () => 1_000_000,
    });
    for (let index = 0; index < 5; index += 1) {
      middleware(fakeRequest("/api/v1/products"), fakeResponse() as unknown as Response, jest.fn() as NextFunction);
    }
    expect(limiter.size).toBe(1);
  });

  it("caps memory by pruning old windows and oldest entries", () => {
    let now = 0;
    const limiter = new LocalIpRateLimiter(2);
    limiter.consume("api.general.ip", "198.51.100.1", 5, now, WINDOW_MS);
    limiter.consume("api.general.ip", "198.51.100.2", 5, now + 1000, WINDOW_MS);
    expect(limiter.size).toBe(2);
    limiter.consume("api.general.ip", "198.51.100.3", 5, now + 2000, WINDOW_MS);
    expect(limiter.size).toBeLessThanOrEqual(2);
    now = WINDOW_MS;
    limiter.consume("api.general.ip", "198.51.100.4", 5, now, WINDOW_MS);
    expect(limiter.size).toBe(1);
  });

  it("ignores non-IP subjects safely through the injected resolver", () => {
    const limiter = new LocalIpRateLimiter();
    const middleware = createApiRateLimitMiddleware({
      limiter,
      resolveIp: () => null,
      windowMs: WINDOW_MS,
      authLimit: 1,
      generalLimit: 1,
    });
    const next = jest.fn();
    middleware(fakeRequest("/api/v1/products"), fakeResponse() as unknown as Response, next as NextFunction);
    middleware(fakeRequest("/api/v1/products"), fakeResponse() as unknown as Response, next as NextFunction);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
