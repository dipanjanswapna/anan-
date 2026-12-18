import type { NextFunction, Request, Response } from "express";
import type { RateLimitDecision } from "./auth-rate-limit.service";

export type ApiRateLimitScope = "api.auth.ip" | "api.general.ip";

/**
 * Per-process fixed-window IP limiter for the global API middleware.
 *
 * This layer runs on every request, so it must not touch PostgreSQL. Auth
 * actions keep their shared PostgreSQL counters (OTP, password, admin) so a
 * lockout holds across replicas. The general IP limit is a coarse flood shield:
 * each replica keeps its own window in memory, and a flood never turns into
 * one database query per request.
 */
export class LocalIpRateLimiter {
  private readonly buckets = new Map<string, { windowStartMs: number; count: number }>();

  constructor(private readonly maxBuckets = 10_000) {}

  consume(
    scope: ApiRateLimitScope,
    subject: string,
    limit: number,
    nowMs: number = Date.now(),
    windowMs: number = 15 * 60 * 1000,
  ): RateLimitDecision {
    if (limit <= 0) return { allowed: true, remaining: Math.max(0, limit) };
    const windowStartMs = Math.floor(nowMs / windowMs) * windowMs;
    const key = `${scope}|${subject}`;
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.windowStartMs !== windowStartMs) {
      if (this.buckets.size >= this.maxBuckets) this.prune(windowStartMs);
      bucket = { windowStartMs, count: 0 };
      this.buckets.set(key, bucket);
    }
    // A spent bucket is not incremented again, so blocked retries never
    // extend a lockout or keep the memory busy.
    if (bucket.count <= limit) bucket.count += 1;
    if (bucket.count > limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((windowStartMs + windowMs - nowMs) / 1000));
      return { allowed: false, retryAfterSeconds };
    }
    return { allowed: true, remaining: Math.max(0, limit - bucket.count) };
  }

  /** Drop entries from old windows; if still full, drop oldest live entries. */
  private prune(activeWindowStartMs: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.windowStartMs !== activeWindowStartMs) this.buckets.delete(key);
    }
    if (this.buckets.size >= this.maxBuckets) {
      const excess = this.buckets.size - this.maxBuckets + 1;
      let dropped = 0;
      for (const key of this.buckets.keys()) {
        this.buckets.delete(key);
        dropped += 1;
        if (dropped >= excess) break;
      }
    }
  }

  get size(): number {
    return this.buckets.size;
  }
}

export type ApiRateLimitMiddlewareOptions = {
  limiter: LocalIpRateLimiter;
  resolveIp: (request: Request) => string | null;
  windowMs: number;
  authLimit: number;
  generalLimit: number;
  now?: () => number;
};

/**
 * Global API rate-limit middleware. Resolves the client IP with the trusted
 * proxy policy and counts in memory; no database call is made per request.
 */
export function createApiRateLimitMiddleware(options: ApiRateLimitMiddlewareOptions) {
  const now = options.now ?? Date.now;
  return (req: Request, res: Response, next: NextFunction): void => {
    // Health checks are polled by Render, uptime monitors and load balancers.
    // Rate-limiting them turns a shared NAT IP into false "unhealthy" alerts.
    if (req.path === "/api/v1/health" || req.path.startsWith("/api/v1/health/")) {
      next();
      return;
    }
    const ip = options.resolveIp(req) ?? "unknown";
    const authPath = req.path.startsWith("/api/v1/auth");
    const decision = options.limiter.consume(
      authPath ? "api.auth.ip" : "api.general.ip",
      ip,
      authPath ? options.authLimit : options.generalLimit,
      now(),
      options.windowMs,
    );
    if (!decision.allowed) {
      res.setHeader("Retry-After", String(decision.retryAfterSeconds));
      res.status(429).json({
        message: "Too many requests. Please try again later.",
        retryAfterSeconds: decision.retryAfterSeconds,
      });
      return;
    }
    next();
  };
}
