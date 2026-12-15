import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { OtpPurpose, UserRole } from "@prisma/client";
import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { ensureCreatorProfile } from "../social-studio/creator-profile";
import { auditAuth } from "./auth-audit";
import { DEFAULT_MOCK_FIXED_PHONES, mockFixedCodeApplies, parsePhoneList } from "./mock-otp";
import { OtpDeliveryService } from "./otp-delivery.service";
import { bdPhoneVariants, toE164Bd } from "./phone";

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_COOLDOWN_MS = 60 * 1000;
const OTP_WINDOW_MS = 15 * 60 * 1000;
// Defaults only: every value is overridable through validated environment
// variables (see app.module.ts). Per purpose, and across every purpose for the
// same number, so an attacker cannot multiply the resend budget by cycling
// through purposes.
const OTP_MAX_REQUESTS = 3;
const OTP_MAX_REQUESTS_PER_PHONE = 6;
const OTP_MAX_ATTEMPTS = 5;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
// Advisory-lock class for one number+purpose OTP request decision.
const OTP_REQUEST_LOCK_CLASS = 831_708;

@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly delivery: OtpDeliveryService,
  ) {}

  private limit(envName: string, fallback: number): number {
    const configured = Number(this.config.get<string | number>(envName));
    return Number.isFinite(configured) && configured > 0 ? Math.trunc(configured) : fallback;
  }

  private get attemptsLimit(): number {
    // `OTP_MAX_ATTEMPTS` is the documented name; the AUTH_ prefix is kept for
    // existing deployments.
    return this.limit("AUTH_OTP_MAX_ATTEMPTS", this.limit("OTP_MAX_ATTEMPTS", OTP_MAX_ATTEMPTS));
  }

  /** Seconds a code stays valid. Default 300, clamped to 60..1800. */
  private get ttlMs(): number {
    const seconds = this.limit("OTP_EXPIRY_SECONDS", OTP_TTL_MS / 1000);
    return Math.min(Math.max(seconds, 60), 1800) * 1000;
  }

  /** Seconds before a resend is allowed. Default 60, clamped to 30..600. */
  private get cooldownMs(): number {
    const seconds = this.limit("OTP_RESEND_COOLDOWN_SECONDS", OTP_COOLDOWN_MS / 1000);
    return Math.min(Math.max(seconds, 30), 600) * 1000;
  }

  /** Development fixed code, or undefined when it is not set. */
  private get mockFixedCode(): string | undefined {
    const raw = this.config.get<string>("OTP_MOCK_FIXED_CODE");
    return raw && /^\d{6}$/.test(raw.trim()) ? raw.trim() : undefined;
  }

  private get mockAllowedPhones(): string[] {
    const configured = parsePhoneList(this.config.get<string>("OTP_MOCK_ALLOWED_PHONES"));
    return configured.length > 0 ? configured : DEFAULT_MOCK_FIXED_PHONES;
  }

  private digest(challengeId: string, code: string): string {
    const secret = this.config.get<string>("OTP_HASH_SECRET");
    if (!secret || secret.length < 32) {
      throw new Error("OTP_HASH_SECRET must be configured with at least 32 characters.");
    }
    return createHmac("sha256", secret).update(`${challengeId}:${code}`).digest("hex");
  }

  async request(phoneInput: string, purpose: OtpPurpose) {
    // Challenges are always stored in E.164, while seeded demo accounts still
    // use the local `01XXXXXXXXX` form. Lookups accept both shapes.
    const phone = toE164Bd(phoneInput);
    const phoneVariants = bdPhoneVariants(phoneInput);
    if (purpose === OtpPurpose.SELLER_PHONE_VERIFICATION) {
      const eligible = await this.prisma.user.findFirst({
        where: { phone: { in: phoneVariants }, role: UserRole.SELLER, isActive: true, sellerProfile: { is: { status: "APPROVED" } } },
        select: { id: true },
      });
      if (!eligible) return { message: "If this number can receive messages, a verification code has been sent." };
    }
    if (purpose === OtpPurpose.ADMIN_LOGIN) {
      const eligible = await this.prisma.user.findFirst({
        where: { phone: { in: phoneVariants }, role: { in: [UserRole.ADMIN, UserRole.STAFF] }, isActive: true },
        select: { id: true },
      });
      if (!eligible) return { message: "If this number can receive messages, a verification code has been sent." };
    }
    const maxPerPurpose = this.limit("AUTH_OTP_REQUEST_PURPOSE_LIMIT", OTP_MAX_REQUESTS);
    const maxPerPhone = this.limit("AUTH_OTP_REQUEST_PHONE_LIMIT", OTP_MAX_REQUESTS_PER_PHONE);
    const now = new Date();
    const windowStart = new Date(now.getTime() - OTP_WINDOW_MS);
    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    // The id is generated up front so the challenge is written once, already
    // carrying its final hash. A two-step create-then-hash left a short window
    // where a concurrent verify could see an unhashable placeholder row.
    const challengeId = randomUUID();
    const codeHash = this.digest(challengeId, code);
    const expiresAt = new Date(now.getTime() + this.ttlMs);

    // The cooldown, the budget and the create are one decision per number and
    // purpose. A number-scoped advisory lock makes two concurrent resends run
    // one after the other, so the second one sees the first one's row and is
    // refused by the cooldown instead of creating a second live code.
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${OTP_REQUEST_LOCK_CLASS}::int, hashtext(${`${purpose}:${phone}`}))`;
      const recentCount = await tx.otpChallenge.count({
        where: { phone, purpose, createdAt: { gte: windowStart } },
      });
      const lastRequest = await tx.otpChallenge.findFirst({
        where: { phone, purpose },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });
      const phoneCount = await tx.otpChallenge.count({
        where: { phone, createdAt: { gte: windowStart } },
      });

      if (lastRequest && now.getTime() - lastRequest.createdAt.getTime() < this.cooldownMs) {
        auditAuth(this.logger, "otp.request", "denied", { reason: "cooldown", purpose, phone });
        throw new HttpException("Please wait before requesting another code.", HttpStatus.TOO_MANY_REQUESTS);
      }
      if (recentCount >= maxPerPurpose || phoneCount >= maxPerPhone) {
        auditAuth(this.logger, "otp.request", "denied", { reason: "rate-limited", purpose, phone });
        throw new HttpException("Too many verification requests. Try again in 15 minutes.", HttpStatus.TOO_MANY_REQUESTS);
      }

      await tx.otpChallenge.create({
        data: {
          id: challengeId,
          phone,
          purpose,
          codeHash,
          expiresAt,
          provider: this.delivery.provider,
          providerStatus: "PENDING",
        },
        select: { id: true },
      });
    });

    try {
      await this.delivery.send(phone, code);
    } catch (error) {
      await this.prisma.otpChallenge.delete({ where: { id: challengeId } }).catch(() => undefined);
      auditAuth(this.logger, "otp.request", "failure", { reason: "delivery-failed", purpose, phone });
      throw error;
    }

    // The code is delivered, so every older unconsumed challenge for this
    // number and purpose is now dead. Without this, an old code looked dead
    // only while the newer challenge was open: once that one used up its
    // attempts, the old row became "the newest unconsumed" again and its code
    // worked. Marking the row spent (consumedAt) keeps one live code per
    // number and purpose.
    await this.prisma
      .$transaction(async (tx) => {
        await tx.otpChallenge.updateMany({
          where: { phone, purpose, consumedAt: null, id: { not: challengeId } },
          data: { consumedAt: new Date() },
        });
        await tx.otpChallenge.update({
          where: { id: challengeId },
          data: {
            sentAt: new Date(),
            providerStatus: this.delivery.isMockActive() ? "MOCKED" : "ACCEPTED",
          },
        });
      })
      .catch(() => undefined);

    auditAuth(this.logger, "otp.request", "success", { purpose, phone, provider: this.delivery.provider });
    return { message: "If this number can receive messages, a verification code has been sent." };
  }

  /**
   * Spend a code for a purpose that does not create a session: proving the
   * number saved on an account, or resetting a password. The caller decides
   * which account the number belongs to.
   */
  async consume(phoneInput: string, purpose: OtpPurpose, code: string): Promise<void> {
    // ADMIN_LOGIN is allowed here only when the caller already proved the
    // password (admin password login's second factor) or is the operator-run
    // bootstrap CLI. It stays out of the session-creating `verify` path.
    if (
      purpose !== OtpPurpose.PHONE_VERIFICATION &&
      purpose !== OtpPurpose.PASSWORD_RESET &&
      purpose !== OtpPurpose.ADMIN_LOGIN
    ) {
      throw new ForbiddenException("This verification purpose cannot be used here.");
    }
    const phone = toE164Bd(phoneInput);
    const now = new Date();
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: { phone, purpose, consumedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: "desc" },
    });
    const maxAttempts = this.attemptsLimit;
    if (!challenge || challenge.attempts >= maxAttempts) {
      auditAuth(this.logger, "otp.consume", "failure", { reason: "missing-or-exhausted", purpose, phone });
      throw new UnauthorizedException("The verification code is invalid or expired.");
    }
    const attempt = await this.prisma.otpChallenge.updateMany({
      where: { id: challenge.id, consumedAt: null, attempts: { lt: maxAttempts } },
      data: { attempts: { increment: 1 } },
    });
    if (attempt.count !== 1) {
      throw new UnauthorizedException("The verification code is invalid or expired.");
    }

    const expected = Buffer.from(challenge.codeHash, "hex");
    const supplied = Buffer.from(this.digest(challenge.id, code), "hex");
    const digestMatches = expected.length === supplied.length && timingSafeEqual(expected, supplied);
    const fixedCodeAccepted =
      !digestMatches &&
      mockFixedCodeApplies({
        provider: this.delivery.provider,
        nodeEnv: this.config.get<string>("NODE_ENV") ?? process.env.NODE_ENV,
        phone,
        code,
        fixedCode: this.mockFixedCode,
        allowedPhones: this.mockAllowedPhones,
      });
    if (!digestMatches && !fixedCodeAccepted) {
      auditAuth(this.logger, "otp.consume", "failure", {
        reason: "incorrect-code",
        purpose,
        phone,
        attempts: challenge.attempts + 1,
      });
      if (challenge.attempts + 1 >= maxAttempts) {
        await this.prisma.otpChallenge.updateMany({ where: { id: challenge.id, consumedAt: null }, data: { consumedAt: now } });
      }
      throw new BadRequestException("The verification code is incorrect.");
    }

    // One code, one use: the guarded update makes a replay a no-op.
    const consumed = await this.prisma.otpChallenge.updateMany({
      where: { id: challenge.id, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });
    if (consumed.count !== 1) {
      throw new UnauthorizedException("The verification code is invalid or expired.");
    }
    auditAuth(this.logger, "otp.consume", "success", { purpose, phone });
  }

  async verify(phoneInput: string, purpose: OtpPurpose, code: string) {
    const sessionPurposes: OtpPurpose[] = [
      OtpPurpose.CUSTOMER_LOGIN,
      OtpPurpose.CUSTOMER_SIGNUP,
      OtpPurpose.SELLER_PHONE_VERIFICATION,
      OtpPurpose.ADMIN_LOGIN,
    ];
    if (!sessionPurposes.includes(purpose)) {
      throw new ForbiddenException("This verification purpose cannot create a session.");
    }
    const phone = toE164Bd(phoneInput);
    const phoneVariants = bdPhoneVariants(phoneInput);
    const now = new Date();
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: { phone, purpose, consumedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: "desc" },
    });

    const maxAttempts = this.attemptsLimit;
    if (!challenge || challenge.attempts >= maxAttempts) {
      auditAuth(this.logger, "otp.verify", "failure", { reason: "missing-or-exhausted", purpose, phone });
      throw new UnauthorizedException("The verification code is invalid or expired.");
    }

    const attempt = await this.prisma.otpChallenge.updateMany({
      where: { id: challenge.id, consumedAt: null, attempts: { lt: maxAttempts } },
      data: { attempts: { increment: 1 } },
    });
    if (attempt.count !== 1) {
      auditAuth(this.logger, "otp.verify", "failure", { reason: "attempt-race", purpose, phone });
      throw new UnauthorizedException("The verification code is invalid or expired.");
    }

    const expected = Buffer.from(challenge.codeHash, "hex");
    const supplied = Buffer.from(this.digest(challenge.id, code), "hex");
    const digestMatches = expected.length === supplied.length && timingSafeEqual(expected, supplied);
    // Development shortcut: a fixed code still has to belong to a real,
    // unexpired challenge and to an allowlisted test number. The helper refuses
    // everything when the provider is not `mock` or the env is production.
    const fixedCodeAccepted =
      !digestMatches &&
      mockFixedCodeApplies({
        provider: this.delivery.provider,
        nodeEnv: this.config.get<string>("NODE_ENV") ?? process.env.NODE_ENV,
        phone,
        code,
        fixedCode: this.mockFixedCode,
        allowedPhones: this.mockAllowedPhones,
      });
    const valid = digestMatches || fixedCodeAccepted;

    if (!valid) {
      auditAuth(this.logger, "otp.verify", "failure", {
        reason: "incorrect-code",
        purpose,
        phone,
        attempts: challenge.attempts + 1,
      });
      if (challenge.attempts + 1 >= maxAttempts) {
        await this.prisma.otpChallenge.updateMany({
          where: { id: challenge.id, consumedAt: null },
          data: { consumedAt: now },
        });
      }
      throw new BadRequestException("The verification code is incorrect.");
    }

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    const user = await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.otpChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) {
        throw new UnauthorizedException("The verification code is invalid or expired.");
      }
      const existingAccount = await tx.user.findFirst({
        where: { OR: [{ normalizedPhone: phone }, { phone: { in: phoneVariants } }] },
        include: { sellerProfile: true },
        orderBy: { phoneVerifiedAt: "asc" },
      });
      let accountId: string;
      let accountPhone: string | null;
      let accountRole: UserRole;
      if (purpose === OtpPurpose.ADMIN_LOGIN) {
        if (!existingAccount || !existingAccount.isActive || (existingAccount.role !== UserRole.ADMIN && existingAccount.role !== UserRole.STAFF)) {
          throw new ForbiddenException("This number is not linked to an active admin account.");
        }
        accountId = existingAccount.id;
        accountPhone = existingAccount.phone;
        accountRole = existingAccount.role;
      } else if (purpose === OtpPurpose.SELLER_PHONE_VERIFICATION) {
        if (!existingAccount || existingAccount.role !== UserRole.SELLER || !existingAccount.isActive || existingAccount.sellerProfile?.status !== "APPROVED") {
          throw new ForbiddenException("This seller account is not approved or active.");
        }
        accountId = existingAccount.id;
        accountPhone = existingAccount.phone;
        accountRole = existingAccount.role;
      } else {
        if (existingAccount && existingAccount.role !== UserRole.CUSTOMER) {
          throw new ForbiddenException("This mobile number is linked to a non-customer account.");
        }
        if (existingAccount && !existingAccount.isActive) {
          throw new ForbiddenException("This customer account is disabled.");
        }
        const customerAccount = existingAccount
          ? await tx.user.update({
              where: { id: existingAccount.id },
              data: { phoneVerifiedAt: now, phone: existingAccount.phone ?? phone, normalizedPhone: phone },
            })
          : await tx.user.create({ data: { phone, normalizedPhone: phone, role: UserRole.CUSTOMER, phoneVerifiedAt: now } });
        accountId = customerAccount.id;
        accountPhone = customerAccount.phone;
        accountRole = customerAccount.role;
      }
      await tx.user.update({ where: { id: accountId }, data: { phoneVerifiedAt: now } });
      await tx.customerSession.create({ data: { userId: accountId, tokenHash, expiresAt } });
      return { id: accountId, phone: accountPhone, role: accountRole };
    });
    // Every account is a creator: provision the public social identity at
    // sign-up. A failure never blocks sign-in; the first social write retries.
    if (user.role === UserRole.CUSTOMER || user.role === UserRole.SELLER) {
      await ensureCreatorProfile(this.prisma, { id: user.id, phone: user.phone, name: null, email: null }).catch((error: unknown) => {
        this.logger.warn(`Could not provision a creator profile for user ${user.id}: ${error instanceof Error ? error.message : "unknown error"}`);
      });
    }
    auditAuth(this.logger, "otp.verify", "success", {
      purpose,
      role: user.role,
      userId: user.id,
    });
    return {
      authenticated: true,
      sessionToken: rawToken,
      expiresAt: expiresAt.toISOString(),
      user,
      message: "You are now signed in to ANAN.",
    };
  }
}
