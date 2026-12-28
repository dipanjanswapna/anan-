import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { auditAuth } from "./auth-audit";
import { AuthEmailsService } from "./auth-emails.service";
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  mfaCryptoAvailable,
  parseRecoveryCodes,
  serializeRecoveryCodes,
  totpOtpAuthUri,
  verifyTotp,
} from "./mfa";
import { verifyPassword } from "./password";
import {
  lockSessionForWrite,
  lockUserSessionsForWrite,
  revokeSessionsLocked,
} from "../customers/customer-session";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const CUSTOMER_TOTP_METHOD = "CUSTOMER_TOTP";

type CustomerUserRow = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  role: string;
  isSuperAdmin: boolean;
  isActive: boolean;
  emailVerifiedAt: Date | null;
  phoneVerifiedAt: Date | null;
  passwordHash: string | null;
  mfaEnabled: boolean;
  mfaSecret: string | null;
  mfaEnrolledAt: Date | null;
  mfaRecoveryCodes: string | null;
  sellerProfile?: { status: string } | null;
};

export interface CustomerTotpStatus {
  available: boolean;
  enabled: boolean;
  enrolledAt: string | null;
  recoveryCodesRemaining: number;
  hasPassword: boolean;
  emailVerified: boolean;
}

/**
 * Customer authenticator-app (TOTP) management and login verification.
 *
 * Enrolment needs a live customer session, a verified email address and the
 * account password (when the account has one). The pending secret is stored
 * encrypted; it becomes active only after the first correct 6-digit code.
 * Recovery codes are shown once and stored as single-use hashes. Disabling
 * needs the password and a current authenticator or recovery code.
 */
@Injectable()
export class CustomerTotpService {
  private readonly logger = new Logger(CustomerTotpService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly authEmails?: AuthEmailsService,
  ) {}

  private tokenFromHeader(authorization?: string): string {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("Please sign in to continue.");
    return match[1];
  }

  private hashToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  private async sessionUser(authorization?: string): Promise<{ sessionId: string; user: CustomerUserRow }> {
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash: this.hashToken(this.tokenFromHeader(authorization)),
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { isActive: true, role: { in: ["CUSTOMER", "SELLER"] } },
      },
      select: { id: true, userId: true },
    });
    if (!session) throw new UnauthorizedException("Your session has expired. Please sign in again.");
    const user = await this.prisma.user.findUnique({
      where: { id: session.userId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        isSuperAdmin: true,
        isActive: true,
        emailVerifiedAt: true,
        phoneVerifiedAt: true,
        passwordHash: true,
        mfaEnabled: true,
        mfaSecret: true,
        mfaEnrolledAt: true,
        mfaRecoveryCodes: true,
        sellerProfile: { select: { status: true } },
      },
    });
    if (!user || !user.isActive || (user.role !== "CUSTOMER" && user.role !== "SELLER")) {
      throw new UnauthorizedException("Your session has expired. Please sign in again.");
    }
    return { sessionId: session.id, user };
  }

  private async reauth(user: { id: string; passwordHash: string | null }, password: string | undefined, action: string) {
    if (!user.passwordHash) return;
    if (!password || !(await verifyPassword(password, user.passwordHash))) {
      auditAuth(this.logger, action, "denied", { reason: "wrong-password", userId: user.id });
      throw new UnauthorizedException("The password is incorrect.");
    }
  }

  private async log(userId: string, action: string, outcome: "success" | "failure", detail?: string) {
    await this.prisma.authIdentityLog
      .create({ data: { userId, action, outcome, detail: detail ?? null } })
      .catch(() => undefined);
  }

  private encryptSecretForStorage(secret: string): string {
    if (!mfaCryptoAvailable()) {
      throw new BadRequestException("Two-factor authentication is not available on this server.");
    }
    return encryptTotpSecret(secret);
  }

  private verifyCandidateCode(
    user: { mfaSecret: string | null },
    code: string,
    label: string,
  ): boolean {
    if (!user.mfaSecret) return false;
    let secret: string;
    try {
      secret = decryptTotpSecret(user.mfaSecret);
    } catch {
      auditAuth(this.logger, label, "failure", { reason: "secret-unreadable" });
      return false;
    }
    return verifyTotp(secret, code);
  }

  async status(authorization?: string): Promise<CustomerTotpStatus> {
    const { user } = await this.sessionUser(authorization);
    const remaining = parseRecoveryCodes(user.mfaRecoveryCodes).filter((entry) => !entry.usedAt).length;
    return {
      available: mfaCryptoAvailable(),
      enabled: Boolean(user.mfaEnabled && user.mfaSecret),
      enrolledAt: user.mfaEnrolledAt?.toISOString() ?? null,
      recoveryCodesRemaining: remaining,
      hasPassword: Boolean(user.passwordHash),
      emailVerified: Boolean(user.emailVerifiedAt),
    };
  }

  /** Begin enrolment. Needs a verified email and the account password. */
  async begin(authorization: string | undefined, password?: string) {
    const { sessionId, user } = await this.sessionUser(authorization);
    if (user.role === "SELLER" && user.sellerProfile?.status !== "APPROVED") {
      throw new ForbiddenException("Your seller account is still awaiting approval.");
    }
    if (!user.emailVerifiedAt) {
      throw new ForbiddenException("Verify your email address before turning on two-factor authentication.");
    }
    await this.reauth(user, password, "customer.totp.begin");
    if (user.mfaEnabled) {
      throw new BadRequestException("Two-factor authentication is already on. Turn it off before setting up a new authenticator.");
    }
    const secret = generateTotpSecret();
    const label = user.email ?? user.id;
    await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId);
      await tx.user.update({
        where: { id: user.id },
        data: {
          mfaSecret: this.encryptSecretForStorage(secret),
          mfaEnabled: false,
          mfaEnrolledAt: null,
        },
      });
    });
    await this.log(user.id, "MFA_ENROL_BEGIN", "success");
    return {
      secret,
      otpauthUri: totpOtpAuthUri(secret, label),
      message: "Scan the QR code, then enter the 6-digit code from your authenticator app.",
    };
  }

  /** Confirm enrolment with the first code. Recovery codes are returned once. */
  async confirm(authorization: string | undefined, input: { password?: string; code: string }) {
    const { sessionId, user } = await this.sessionUser(authorization);
    await this.reauth(user, input.password, "customer.totp.confirm");
    if (!user.mfaSecret) throw new BadRequestException("Start two-factor authentication setup first.");
    if (!this.verifyCandidateCode(user, input.code, "customer.totp.confirm")) {
      throw new UnauthorizedException("That code does not match. Check the time on your phone and try again.");
    }
    const codes = generateRecoveryCodes(10);
    const entries = codes.map((code) => ({ hash: hashRecoveryCode(code), usedAt: null }));
    await this.prisma.$transaction(async (tx) => {
      await lockUserSessionsForWrite(tx, sessionId, user.id);
      await tx.user.update({
        where: { id: user.id },
        data: {
          mfaEnabled: true,
          mfaEnrolledAt: new Date(),
          mfaRecoveryCodes: serializeRecoveryCodes(entries),
        },
      });
      await revokeSessionsLocked(tx, { userId: user.id, id: { not: sessionId } });
    });
    await this.log(user.id, "MFA_ENROLLED", "success");
    await this.authEmails?.sendTwoFactorChanged(user.id, true);
    auditAuth(this.logger, "customer.totp.confirm", "success", { userId: user.id });
    return {
      recoveryCodes: codes,
      message: "Two-factor authentication is on. Save these recovery codes somewhere safe; each one works once.",
    };
  }

  /** Turn TOTP off with the password and a current authenticator or recovery code. */
  async disable(authorization: string | undefined, input: { password?: string; code: string }) {
    const { sessionId, user } = await this.sessionUser(authorization);
    await this.reauth(user, input.password, "customer.totp.disable");
    if (!user.mfaEnabled || !user.mfaSecret) {
      throw new BadRequestException("Two-factor authentication is not on for this account.");
    }
    const candidate = input.code.trim();
    const isRecovery = /^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/.test(candidate);
    if (isRecovery) {
      const entries = parseRecoveryCodes(user.mfaRecoveryCodes);
      const target = hashRecoveryCode(candidate);
      if (!entries.some((entry) => entry.hash === target && !entry.usedAt)) {
        throw new UnauthorizedException("That recovery code is not valid. Two-factor authentication stays on.");
      }
    } else if (!this.verifyCandidateCode(user, candidate, "customer.totp.disable")) {
      throw new UnauthorizedException("That code does not match. Two-factor authentication stays on.");
    }
    await this.prisma.$transaction(async (tx) => {
      await lockUserSessionsForWrite(tx, sessionId, user.id);
      await tx.user.update({
        where: { id: user.id },
        data: { mfaSecret: null, mfaEnabled: false, mfaEnrolledAt: null, mfaRecoveryCodes: null },
      });
      await revokeSessionsLocked(tx, { userId: user.id, id: { not: sessionId } });
    });
    await this.log(user.id, "MFA_DISABLED", "success");
    await this.authEmails?.sendTwoFactorChanged(user.id, false);
    auditAuth(this.logger, "customer.totp.disable", "success", { userId: user.id });
    return { message: "Two-factor authentication is off. Your other sessions were signed out." };
  }

  /** Replace recovery codes after proving the password and a current code. */
  async regenerateRecoveryCodes(authorization: string | undefined, input: { password?: string; code: string }) {
    const { sessionId, user } = await this.sessionUser(authorization);
    await this.reauth(user, input.password, "customer.totp.recovery_regenerate");
    if (!user.mfaEnabled || !user.mfaSecret) {
      throw new BadRequestException("Turn on two-factor authentication first.");
    }
    if (!this.verifyCandidateCode(user, input.code, "customer.totp.recovery_regenerate")) {
      throw new UnauthorizedException("That code does not match.");
    }
    const codes = generateRecoveryCodes(10);
    const entries = codes.map((code) => ({ hash: hashRecoveryCode(code), usedAt: null }));
    await this.prisma.$transaction(async (tx) => {
      await lockUserSessionsForWrite(tx, sessionId, user.id);
      await tx.user.update({
        where: { id: user.id },
        data: { mfaRecoveryCodes: serializeRecoveryCodes(entries) },
      });
      await revokeSessionsLocked(tx, { userId: user.id, id: { not: sessionId } });
    });
    await this.log(user.id, "MFA_RECOVERY_REGENERATED", "success", "regenerated");
    await this.authEmails?.sendTwoFactorRecoveryRegenerated(user.id);
    return {
      recoveryCodes: codes,
      message: "New recovery codes issued. The old codes no longer work.",
    };
  }

  /**
   * Create a short-lived TOTP challenge after a password or Google sign-in.
   * No session exists until the challenge is verified.
   */
  async createLoginChallenge(
    user: { id: string; mfaEnabled: boolean; mfaSecret: string | null },
    rememberDevice = true,
  ): Promise<{
    mfaRequired: true;
    mfaMethod: "TOTP";
    mfaChallengeToken: string;
    mfaExpiresAt: string;
    message: string;
  } | null> {
    if (!user.mfaEnabled || !user.mfaSecret) return null;
    if (!mfaCryptoAvailable()) {
      throw new ForbiddenException("Two-factor authentication is required, but this server cannot verify codes. Contact ANAN support.");
    }
    const rawChallenge = randomBytes(32).toString("base64url");
    const challengeHash = createHash("sha256").update(rawChallenge).digest("hex");
    const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
    await this.prisma.adminMfaChallenge.create({
      data: {
        userId: user.id,
        challengeHash,
        method: CUSTOMER_TOTP_METHOD,
        rememberDevice,
        expiresAt,
      },
    });
    auditAuth(this.logger, "customer.login.mfa", "success", { stage: "totp-required", userId: user.id });
    return {
      mfaRequired: true,
      mfaMethod: "TOTP",
      mfaChallengeToken: rawChallenge,
      mfaExpiresAt: expiresAt.toISOString(),
      message: "Enter the 6-digit code from your authenticator app, or a recovery code, to finish signing in.",
    };
  }

  private async spendRecoveryCode(userId: string, candidate: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { mfaRecoveryCodes: true },
    });
    const entries = parseRecoveryCodes(user?.mfaRecoveryCodes);
    const target = hashRecoveryCode(candidate);
    const index = entries.findIndex((entry) => entry.hash === target && !entry.usedAt);
    if (index < 0) return false;
    entries[index] = { ...entries[index], usedAt: new Date() };
    const updated = await this.prisma.user.updateMany({
      where: { id: userId, mfaRecoveryCodes: user?.mfaRecoveryCodes ?? null },
      data: { mfaRecoveryCodes: serializeRecoveryCodes(entries) },
    });
    if (updated.count !== 1) return false;
    await this.prisma.mfaRecoveryUsage.create({ data: { userId } }).catch(() => undefined);
    await this.log(userId, "MFA_RECOVERY_USED", "success", "recovery-code");
    return true;
  }

  private async spendChallenge(id: string): Promise<boolean> {
    const result = await this.prisma.adminMfaChallenge.updateMany({
      where: { id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    return result.count === 1;
  }

  /**
   * Verify a customer TOTP login challenge. A recovery code (XXXX-XXXX) is
   * accepted once in place of the authenticator code and is spent atomically.
   */
  async verifyLoginChallenge(challengeToken: string, code: string): Promise<{
    user: CustomerUserRow;
    rememberDevice: boolean;
  }> {
    const trimmed = challengeToken.trim();
    const candidate = code.trim();
    if (!/^[A-Za-z0-9_-]{20,}$/.test(trimmed)) {
      throw new BadRequestException("Enter the code from your authenticator app or a recovery code.");
    }
    const challenge = await this.prisma.adminMfaChallenge.findFirst({
      where: {
        challengeHash: this.hashToken(trimmed),
        method: CUSTOMER_TOTP_METHOD,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        userId: true,
        failedAttempts: true,
        rememberDevice: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            role: true,
            isSuperAdmin: true,
            isActive: true,
            emailVerifiedAt: true,
            phoneVerifiedAt: true,
            passwordHash: true,
            mfaEnabled: true,
            mfaSecret: true,
            mfaEnrolledAt: true,
            mfaRecoveryCodes: true,
            sellerProfile: { select: { status: true } },
          },
        },
      },
    });
    if (!challenge || !challenge.user.isActive || (challenge.user.role !== "CUSTOMER" && challenge.user.role !== "SELLER")) {
      auditAuth(this.logger, "customer.login.mfa", "denied", { reason: "unknown-or-expired-challenge" });
      throw new UnauthorizedException("This sign-in step has expired. Sign in again.");
    }
    const user = challenge.user;
    if (user.role === "SELLER" && user.sellerProfile?.status !== "APPROVED") {
      throw new ForbiddenException("Your seller account is still awaiting approval.");
    }
    if ((challenge.failedAttempts ?? 0) >= MAX_FAILED_ATTEMPTS) {
      await this.spendChallenge(challenge.id);
      throw new UnauthorizedException("This sign-in step has expired. Sign in again.");
    }

    let passed = false;
    const isRecovery = /^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/.test(candidate);
    if (isRecovery) {
      passed = await this.spendRecoveryCode(user.id, candidate);
    } else {
      passed = this.verifyCandidateCode(user, candidate, "customer.login.mfa");
    }
    if (!passed) {
      const attempts = (challenge.failedAttempts ?? 0) + 1;
      if (attempts >= MAX_FAILED_ATTEMPTS) {
        await this.spendChallenge(challenge.id);
        throw new UnauthorizedException("This sign-in step has expired. Sign in again.");
      }
      await this.prisma.adminMfaChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null },
        data: { failedAttempts: attempts },
      });
      throw new UnauthorizedException("That code is wrong. Check your authenticator app and try again.");
    }
    const spent = await this.spendChallenge(challenge.id);
    if (!spent) throw new UnauthorizedException("This sign-in step has expired. Sign in again.");
    await this.log(user.id, "MFA_VERIFIED", "success", isRecovery ? "recovery-code" : "totp");
    auditAuth(this.logger, "customer.login.mfa", "success", { userId: user.id, recovery: isRecovery });
    return { user, rememberDevice: challenge.rememberDevice !== false };
  }
}
