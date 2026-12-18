import type { NextFunction, Request, Response } from "express";
import { createApiRateLimitMiddleware, LocalIpRateLimiter } from "./api-rate-limit";

function makeRequest(path: string): Request {
  return { path } as Request;
}

function makeResponse() {
  const res = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    setHeader(name: string, value: string) {
      this.headers[name.toLowerCase()] = value;
      return this;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe("global API rate limit middleware", () => {
  it("always lets health probes through, even after the IP budget is spent", () => {
    const limiter = new LocalIpRateLimiter();
    const middleware = createApiRateLimitMiddleware({
      limiter,
      resolveIp: () => "203.0.113.10",
      windowMs: 60_000,
      authLimit: 1,
      generalLimit: 1,
      now: () => 1_000_000,
    });

    // Spend the general budget on an ordinary endpoint.
    const first = makeResponse();
    const firstNext = jest.fn() as NextFunction;
    middleware(makeRequest("/api/v1/platform"), first as unknown as Response, firstNext);
    expect(firstNext).toHaveBeenCalledTimes(1);

    // An ordinary request is refused now.
    const blocked = makeResponse();
    const blockedNext = jest.fn() as NextFunction;
    middleware(makeRequest("/api/v1/platform"), blocked as unknown as Response, blockedNext);
    expect(blockedNext).not.toHaveBeenCalled();
    expect(blocked.statusCode).toBe(429);

    // Render and uptime monitors still reach readiness and liveness.
    for (const path of ["/api/v1/health", "/api/v1/health/ready", "/api/v1/health/live"]) {
      const response = makeResponse();
      const next = jest.fn() as NextFunction;
      middleware(makeRequest(path), response as unknown as Response, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(response.statusCode).toBe(200);
    }
  });

  it("still limits authentication paths separately", () => {
    const limiter = new LocalIpRateLimiter();
    const middleware = createApiRateLimitMiddleware({
      limiter,
      resolveIp: () => "203.0.113.20",
      windowMs: 60_000,
      authLimit: 1,
      generalLimit: 10,
      now: () => 1_000_000,
    });

    const firstNext = jest.fn() as NextFunction;
    middleware(makeRequest("/api/v1/auth/otp/request"), makeResponse() as unknown as Response, firstNext);
    expect(firstNext).toHaveBeenCalledTimes(1);

    const second = makeResponse();
    const secondNext = jest.fn() as NextFunction;
    middleware(makeRequest("/api/v1/auth/otp/request"), second as unknown as Response, secondNext);
    expect(secondNext).not.toHaveBeenCalled();
    expect(second.statusCode).toBe(429);
  });
});
