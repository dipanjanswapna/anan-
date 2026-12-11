import { BadRequestException, ForbiddenException, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { OtpPurpose } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { auditAuth } from "./auth-audit";
import { checkPasswordStrength, hashPassword, verifyDummyPassword, verifyPassword } from "./password";
import { OtpService } from "./otp.service";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000;

export interface AdminLoginUserView {
  id: string;
  name: string | null;
  email: string | null;
  role: string;
  isSuperAdmin: boolean;
}

export interface AdminLoginResult {
  authenticated: boolean;
  sessionToken?: string;
  expiresAt?: string;
  user?: AdminLoginUserView;
  mfaRequired?: boolean;
  mfaChallengeToken?: string;
  mfaExpiresAt?: string;
  message: string;
}

/**
 * Email + password sign-in for administrators and staff, with phone OTP as
 * the second factor.
 *
 * Flow:
 * 1. `login` checks the password. It creates NO session. For an ADMIN/STAFF
 *    account it sends a 6-digit code to the account phone (purpose
 *    ADMIN_LOGIN) and returns a short-lived, single-use challenge token.
 * 2. `verifyMfa` checks the code with the OTP service, which consumes it, and
 *    only then creates the session.
 *
 * The challenge token is stored only as a SHA-256 hash with a 5-minute
 * expiry, so a leaked response cannot be replayed for long, and the endpoint
 * answers the same generic message while the account lookup and the hash
 * comparison run either way. Accounts created before MFA (or without a
 * phone) keep the old one-step behaviour until they add a verified phone;
 * the bootstrap path always sets one.
 */
@Injectable()
export class AdminLoginService {
  private readonly logger = new Logger(AdminLoginService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config?: ConfigService,
    private readonly otp?: OtpService,
  ) {}

  private get mfaEnabled(): boolean {
    // Tests and older wiring construct this service with only Prisma. Real
    // deploys always pass ConfigService + OtpService through AuthModule.
    return Boolean(this.config && this.otp);
  }

  private adminUserWhere() {
    return { role: { in: ["ADMIN", "STAFF"] as const } };
  }

  async login(email: string, password: string): Promise<AdminLoginResult> {
    const normalized = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalized },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        normalizedPhone: true,
        phoneVerifiedAt: true,
        role: true,
        isActive: true,
        isSuperAdmin: true,
        passwordHash: true,
      },
    });

    // A missing account still pays for one hash comparison.
    if (!user?.passwordHash) {
      await verifyDummyPassword(password);
      auditAuth(this.logger, "admin.login", "denied", { reason: "unknown-account" });
      throw new UnauthorizedException("Email or password is incorrect.");
    }
    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      auditAuth(this.logger, "admin.login", "denied", { reason: "incorrect-password", userId: user.id });
      throw new UnauthorizedException("Email or password is incorrect.");
    }
    if (user.role !== "ADMIN" && user.role !== "STAFF") {
      auditAuth(this.logger, "admin.login", "denied", { reason: "not-staff", role: user.role, userId: user.id });
      throw new UnauthorizedException("This account cannot open the admin console.");
    }
    if (!user.isActive) {
      auditAuth(this.logger, "admin.login", "denied", { reason: "inactive", userId: user.id });
      throw new UnauthorizedException("This account is suspended. Contact the platform owner.");
    }

    const phone = user.normalizedPhone ?? user.phone ?? null;
    const needsMfa = this.mfaEnabled && Boolean(phone) && Boolean(user.phoneVerifiedAt);
    if (!needsMfa) {
      return this.issueSession(user);
    }

    // Second factor: send the code now, return only a challenge handle.
    await this.otp!.request(phone!, OtpPurpose.ADMIN_LOGIN);
    const rawChallenge = randomBytes(32).toString("base64url");
    const challengeHash = createHash("sha256").update(rawChallenge).digest("hex");
    const challengeExpiresAt = new Date(Date.now() + MFA_CHALLENGE_TTL_MS);
    await this.prisma.adminMfaChallenge.create({
      data: { userId: user.id, challengeHash, expiresAt: challengeExpiresAt },
    });
    auditAuth(this.logger, "admin.login.mfa", "success", { stage: "code-sent", userId: user.id });
    return {
      authenticated: false,
      mfaRequired: true,
      mfaChallengeToken: rawChallenge,
      mfaExpiresAt: challengeExpiresAt.toISOString(),
      message: "Password accepted. Enter the 6-digit code sent to your mobile number to finish signing in.",
    };
  }

  /** Finish an admin sign-in after the phone code. The code is consumed once. */
  async verifyMfa(challengeToken: string, code: string): Promise<AdminLoginResult> {
    if (!this.mfaEnabled) {
      throw new BadRequestException("Two-step sign-in is not available on this server.");
    }
    const trimmed = challengeToken.trim();
    if (!/^[A-Za-z0-9_-]{20,}$/.test(trimmed) || !/^\d{6}$/.test(code.trim())) {
      throw new BadRequestException("Enter the 6-digit code from your mobile number.");
    }
    const challengeHash = createHash("sha256").update(trimmed).digest("hex");
    const now = new Date();
    const challenge = await this.prisma.adminMfaChallenge.findFirst({
      where: { challengeHash, consumedAt: null, expiresAt: { gt: now } },
      select: {
        id: true,
        userId: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            normalizedPhone: true,
            phoneVerifiedAt: true,
            role: true,
            isActive: true,
            isSuperAdmin: true,
          },
        },
      },
    });
    if (!challenge || challenge.user.role !== "ADMIN" && challenge.user.role !== "STAFF") {
      auditAuth(this.logger, "admin.login.mfa", "denied", { reason: "unknown-or-expired-challenge" });
      throw new UnauthorizedException("This sign-in step has expired. Sign in again.");
    }
    const user = challenge.user;
    if (!user.isActive) {
      auditAuth(this.logger, "admin.login.mfa", "denied", { reason: "inactive", userId: user.id });
      throw new UnauthorizedException("This account is suspended. Contact the platform owner.");
    }
    const phone = user.normalizedPhone ?? user.phone;
    if (!phone || !user.phoneVerifiedAt) {
      auditAuth(this.logger, "admin.login.mfa", "denied", { reason: "no-verified-phone", userId: user.id });
      throw new UnauthorizedException("This account has no verified mobile number for two-step sign-in.");
    }

    // The OTP service consumes the code (single use, attempt-limited). Only
    // a correct code spends the challenge, so a typo does not burn it.
    await this.otp!.consume(phone, OtpPurpose.ADMIN_LOGIN, code.trim());
    const spent = await this.prisma.adminMfaChallenge.updateMany({
      where: { id: challenge.id, consumedAt: null },
      data: { consumedAt: now },
    });
    if (spent.count !== 1) {
      throw new UnauthorizedException("This sign-in step has expired. Sign in again.");
    }
    return this.issueSession(user);
  }

  private async issueSession(user: {
    id: string;
    name: string | null;
    email: string | null;
    role: string;
    isSuperAdmin: boolean;
  }) {
    const now = new Date();
    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    await this.prisma.customerSession.create({ data: { userId: user.id, tokenHash, expiresAt } });
    auditAuth(this.logger, "admin.login", "success", { userId: user.id, role: user.role, superAdmin: user.isSuperAdmin });
    return {
      authenticated: true,
      sessionToken: rawToken,
      expiresAt: expiresAt.toISOString(),
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        isSuperAdmin: user.isSuperAdmin,
      },
      message: "Signed in to the ANAN admin console.",
    };
  }
}
