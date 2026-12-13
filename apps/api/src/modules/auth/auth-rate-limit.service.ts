import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, randomUUID } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { auditAuth } from "./auth-audit";
import { resolveClientIp } from "./client-ip";

/** Scopes are explicit strings so a counter can never be shared across actions. */
export type AuthRateLimitScope =
  | "api.general.ip"
  | "api.auth.ip"
  | "otp.request.ip"
  | "otp.verify.ip"
  | "demo.signin.ip"
  | "admin.login.ip"
  | "password.login.ip"
  | "password.signup.ip"
  | "password.reset.ip";

export type RateLimitDecision =
  | { allowed: true; remaining: number }
  | { allowed: false; retryAfterSeconds: number };

export type AuthRateLimits = {
  windowMs: number;
  otpRequestIp: number;
  otpRequestPhone: number;
  otpRequestPurpose: number;
  otpVerifyIp: number;
  otpAttempts: number;
  demoLoginIp: number;
  adminLoginIp: number;
  passwordLoginIp: number;
  passwordSignupIp: number;
  passwordResetIp: number;
};

const DEFAULTS: AuthRateLimits = {
  windowMs: 15 * 60 * 1000,
  otpRequestIp: 10,
  otpRequestPhone: 6,
  otpRequestPurpose: 3,
  otpVerifyIp: 20,
  otpAttempts: 5,
  demoLoginIp: 10,
  adminLoginIp: 10,
  passwordLoginIp: 20,
  passwordSignupIp: 10,
  passwordResetIp: 10,
};

/**
 * Distributed, PostgreSQL-backed rate limiting for authentication endpoints.
 *
 * Counters live in `AuthRateLimitBucket`, keyed by (scope, hashed subject,
 * aligned window). One `INSERT ... ON CONFLICT ... DO UPDATE ... RETURNING`
 * statement increments and reads the counter atomically, so concurrent requests
 * on the same or different API replicas cannot lose increments. There is no
 * in-process state and no extra infrastructure: the existing PostgreSQL
 * database is authoritative, which is why no Redis is required.
 */
@Injectable()
export class AuthRateLimitService {
  private readonly logger = new Logger(AuthRateLimitService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  get enabled(): boolean {
    return this.config.get<string | boolean>("AUTH_RATE_LIMIT_ENABLED") !== "false"
      && this.config.get<string | boolean>("AUTH_RATE_LIMIT_ENABLED") !== false;
  }

  get limits(): AuthRateLimits {
    const number = (key: keyof AuthRateLimits): number => {
      const configured = Number(this.config.get<string | number>(this.envName(key)));
      return Number.isFinite(configured) && configured > 0 ? Math.trunc(configured) : DEFAULTS[key];
    };
    return {
      windowMs: number("windowMs"),
      otpRequestIp: number("otpRequestIp"),
      otpRequestPhone: number("otpRequestPhone"),
      otpRequestPurpose: number("otpRequestPurpose"),
      otpVerifyIp: number("otpVerifyIp"),
      otpAttempts: number("otpAttempts"),
      demoLoginIp: number("demoLoginIp"),
      adminLoginIp: number("adminLoginIp"),
      passwordLoginIp: number("passwordLoginIp"),
      passwordSignupIp: number("passwordSignupIp"),
      passwordResetIp: number("passwordResetIp"),
    };
  }

  private envName(key: keyof AuthRateLimits): string {
    switch (key) {
      case "windowMs":
        return "AUTH_RATE_LIMIT_WINDOW_MS";
      case "otpRequestIp":
        return "AUTH_OTP_REQUEST_IP_LIMIT";
      case "otpRequestPhone":
        return "AUTH_OTP_REQUEST_PHONE_LIMIT";
      case "otpRequestPurpose":
        return "AUTH_OTP_REQUEST_PURPOSE_LIMIT";
      case "otpVerifyIp":
        return "AUTH_OTP_VERIFY_IP_LIMIT";
      case "otpAttempts":
        return "AUTH_OTP_MAX_ATTEMPTS";
      case "demoLoginIp":
        return "AUTH_DEMO_LOGIN_IP_LIMIT";
      case "adminLoginIp":
        return "AUTH_ADMIN_LOGIN_IP_LIMIT";
      case "passwordLoginIp":
        return "AUTH_PASSWORD_LOGIN_IP_LIMIT";
      case "passwordSignupIp":
        return "AUTH_PASSWORD_SIGNUP_IP_LIMIT";
      case "passwordResetIp":
        return "AUTH_PASSWORD_RESET_IP_LIMIT";
    }
  }

  /** Resolve the client address through the configured trusted-proxy policy. */
  clientIp(request: {
    socket?: { remoteAddress?: string | null };
    headers?: Record<string, string | string[] | undefined>;
  }): string | null {
    return resolveClientIp(request.socket?.remoteAddress, request.headers?.["x-forwarded-for"], {
      trustedProxyCidrs: (this.config.get<string>("AUTH_TRUSTED_PROXY_CIDRS") ?? "").split(","),
      trustedProxyHops: Number(this.config.get<string | number>("AUTH_TRUSTED_PROXY_HOPS") ?? 0),
    });
  }

  /** Hash the subject so the table never stores a raw IP address. */
  private subjectKey(scope: AuthRateLimitScope, subject: string): string {
    const secret = this.config.get<string>("OTP_HASH_SECRET") ?? "anan-auth-rate-limit-local";
    return createHmac("sha256", secret).update(`${scope}|${subject}`).digest("hex");
  }

  async consume(scope: AuthRateLimitScope, subject: string, limit: number): Promise<RateLimitDecision> {
    if (!this.enabled || limit <= 0) return { allowed: true, remaining: Math.max(0, limit) };

    const now = Date.now();
    const { windowMs } = this.limits;
    // Windows are aligned to absolute time, so every replica computes the same
    // bucket boundaries without coordination.
    const windowStartMs = Math.floor(now / windowMs) * windowMs;
    const windowStart = new Date(windowStartMs);
    const expiresAt = new Date(windowStartMs + windowMs);
    let count: number;
    const subjectKey = this.subjectKey(scope, subject);

    try {
      // Peek first: once the limit is spent, a blocked request must NOT add to
      // the counter. Counting blocked hits made the lockout feed itself —
      // every retry from one shared preview IP (many users behind one NAT)
      // kept the bucket full until the whole 15-minute window ended.
      const existing = await this.prisma.authRateLimitBucket.findUnique({
        where: { scope_subjectKey_windowStart: { scope, subjectKey, windowStart } },
        select: { count: true },
      });
      if (existing && existing.count > limit) {
        const retryAfterSeconds = Math.max(1, Math.ceil((expiresAt.getTime() - now) / 1000));
        auditAuth(this.logger, "rate_limit.exceeded", "denied", { scope, limit, retryAfterSeconds });
        return { allowed: false, retryAfterSeconds };
      }

      const rows = await this.prisma.$queryRaw<Array<{ count: number }>>`
        INSERT INTO "AuthRateLimitBucket"
          ("id", "scope", "subjectKey", "windowStart", "count", "expiresAt", "createdAt", "updatedAt")
        VALUES
          (${randomUUID()}, ${scope}, ${subjectKey}, ${windowStart}, 1, ${expiresAt}, now(), now())
        ON CONFLICT ("scope", "subjectKey", "windowStart")
        DO UPDATE SET "count" = LEAST("AuthRateLimitBucket"."count" + 1, ${limit + 1}), "updatedAt" = now()
        RETURNING "count"`;
      count = Number(rows[0]?.count ?? 1);
    } catch (error) {
      // Fail open: a counter outage must not lock every user out of sign-in.
      // OTP delivery and session creation still fail closed when the database
      // is unavailable, so this does not weaken authentication itself.
      this.logger.error(`Rate-limit counter unavailable for ${scope}: ${error instanceof Error ? error.message : String(error)}`);
      auditAuth(this.logger, "rate_limit.check", "failure", { scope, reason: "counter-unavailable" });
      return { allowed: true, remaining: 0 };
    }

    // Prune finished windows on the first hit of a window instead of on every
    // request: bounded work, no unbounded table growth, and safe with replicas.
    if (count === 1) {
      void this.prisma.authRateLimitBucket
        .deleteMany({ where: { expiresAt: { lt: new Date(now) } } })
        .catch(() => undefined);
    }

    if (count > limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((expiresAt.getTime() - now) / 1000));
      auditAuth(this.logger, "rate_limit.exceeded", "denied", { scope, limit, retryAfterSeconds });
      return { allowed: false, retryAfterSeconds };
    }
    return { allowed: true, remaining: Math.max(0, limit - count) };
  }

  /**
   * Give one slot back after a successful sign-in. Successful logins are not
   * attacks, so they must not burn the budget that only failed attempts
   * should consume. Flooding still stops: failures keep adding up, and a
   * success only ever frees the single slot its own attempt used.
   */
  async refund(scope: AuthRateLimitScope, subject: string): Promise<void> {
    if (!this.enabled) return;
    const { windowMs } = this.limits;
    const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
    try {
      await this.prisma.authRateLimitBucket.updateMany({
        where: { scope, subjectKey: this.subjectKey(scope, subject), windowStart, count: { gt: 0 } },
        data: { count: { decrement: 1 } },
      });
    } catch (error) {
      // A missed refund only tightens the limit for this window; never fail a
      // successful sign-in because of it.
      this.logger.warn(`Rate-limit refund unavailable for ${scope}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
