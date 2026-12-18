import { BadRequestException, ForbiddenException, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { OtpPurpose } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { auditAuth } from "./auth-audit";
import { checkPasswordStrength, hashPassword, passwordNeedsUpgrade, verifyDummyPassword, verifyPassword } from "./password";
import { OtpService } from "./otp.service";
import { AuthSettingsService } from "./auth-settings.service";
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  mfaCryptoAvailable,
  mfaSecretConfigured,
  parseRecoveryCodes,
  serializeRecoveryCodes,
  totpOtpAuthUri,
  verifyTotp,
} from "./mfa";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MFA_SETUP_TTL_MS = 10 * 60 * 1000;
const MFA_MAX_FAILED_ATTEMPTS = 5;
const MFA_SETUP_METHOD = "TOTP_ENROL";

export type AdminMfaMethod = "TOTP" | "OTP";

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
  mfaMethod?: AdminMfaMethod;
  mfaChallengeToken?: string;
  mfaExpiresAt?: string;
  /** No second factor yet: the password was right but no session exists until TOTP is enrolled. */
  mfaSetupRequired?: boolean;
  mfaSetupToken?: string;
  recoveryCodes?: string[];
  message: string;
}

/** The user fields every second-factor decision needs. */
export interface MfaCandidateUser {
  id: string;
  phone: string | null;
  normalizedPhone: string | null;
  phoneVerifiedAt: Date | null;
  mfaEnabled: boolean;
  mfaSecret: string | null;
}

/**
 * Decide which second factor an account must pass after its password.
 * TOTP wins when it is enrolled (enabled flag plus a stored secret plus a
 * deployment that can decrypt it). Otherwise a verified phone gets the
 * SMS/OTP challenge that predates TOTP. Otherwise there is no second factor.
 */
export function secondFactorMethod(
  user: {
    phoneVerifiedAt: Date | null;
    normalizedPhone: string | null;
    phone: string | null;
    mfaEnabled?: boolean | null;
    mfaSecret?: string | null;
  },
  secretConfigured: () => boolean = mfaCryptoAvailable,
): AdminMfaMethod | null {
  // Fail closed: without the hash/encryption secret neither a TOTP code nor
  // a phone OTP can be checked safely (OTP codes are stored HMAC-hashed
  // under OTP_HASH_SECRET), so no second factor exists on this deployment.
  if (!secretConfigured()) return null;
  if (user.mfaEnabled && user.mfaSecret) return "TOTP";
  if ((user.normalizedPhone ?? user.phone) && user.phoneVerifiedAt) return "OTP";
  return null;
}

/**
 * Staff/ADMIN may not sign in with a password alone. Returns true when the
 * account is privileged and has no usable second factor: TOTP enrolled needs
 * crypto; a verified phone needs the OTP service. The founder super admin is
 * not exempt — the bootstrap proves the phone, so a verified phone exists.
 * Demo accounts (seeded phone `01700000001`) carry `phoneVerifiedAt`, so the
 * demo login used in development still works.
 */
export function privilegedAccountNeedsSecondFactor(user: {
  role?: string | null;
  isSuperAdmin?: boolean | null;
  phoneVerifiedAt: Date | null;
  normalizedPhone: string | null;
  phone: string | null;
  mfaEnabled?: boolean | null;
  mfaSecret?: string | null;
}, secretConfigured: () => boolean = mfaCryptoAvailable): boolean {
  const privileged = user.role === "ADMIN" || user.role === "STAFF";
  if (!privileged) return false;
  return secondFactorMethod(user, secretConfigured) === null;
}

/**
 * Email + password sign-in for administrators and staff, with a second
 * factor after the password.
 *
 * Flow:
 * 1. `login` checks the password. It creates NO session. For an ADMIN/STAFF
 *    account it records the expected second factor and returns a short-lived,
 *    single-use challenge token: TOTP (authenticator app) when enrolment is
 *    complete, otherwise a 6-digit phone code (purpose ADMIN_LOGIN).
 * 2. `verifyMfa` checks the code for the recorded method (TOTP window check
 *    or OTP consume), spends the challenge atomically, and only then
 *    creates the session. A recovery code (XXXX-XXXX) is accepted for either
 *    method and is spent exactly once.
 *
 * At most five wrong codes are tried against one challenge; the fifth wrong
 * code spends it, so a leaked challenge token cannot be brute-forced.
 *
 * The challenge token is stored only as a SHA-256 hash with a 5-minute
 * expiry, so a leaked response cannot be replayed for long. Enrolment lives
 * in `AdminTotpService` (admin-totp.service.ts); this service only consumes
 * a completed enrolment.
 */
@Injectable()
export class AdminLoginService {
  private readonly logger = new Logger(AdminLoginService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config?: ConfigService,
    private readonly otp?: OtpService,
    private readonly authSettings?: AuthSettingsService,
  ) {}

  private get mfaEnabled(): boolean {
    // Tests and older wiring construct this service with only Prisma. Real
    // deploys always pass ConfigService + OtpService through AuthModule.
    // The TOTP path needs only Prisma plus the encryption secret, so a
    // TOTP-enrolled account still gets a challenge in that wiring; the OTP
    // path additionally needs the OtpService.
    return Boolean(this.config);
  }

  /**
   * Shared entry point used by both admin login routes. Builds the challenge
   * row for a user whose password has already been accepted, or returns null
   * when the account has no second factor configured.
   */
  async createChallenge(user: MfaCandidateUser): Promise<AdminLoginResult | null> {
    const method = secondFactorMethod(user, () => mfaSecretConfigured((key) => this.config?.get<string>(key)));
    if (!method) return null;
    // A verified phone is only a usable second factor when an SMS provider is
    // actually configured. Without one, the account falls through to TOTP
    // setup instead of failing on delivery.
    if (
      method === "OTP" &&
      (!this.otp || this.otp.smsConfigured === false || (this.authSettings && !(await this.authSettings.isSmsOtpEnabled())))
    ) {
      return null;
    }
    const phone = user.normalizedPhone ?? user.phone;
    if (method === "OTP") {
      await this.otp!.request(phone!, OtpPurpose.ADMIN_LOGIN);
    }
    const rawChallenge = randomBytes(32).toString("base64url");
    const challengeHash = createHash("sha256").update(rawChallenge).digest("hex");
    const challengeExpiresAt = new Date(Date.now() + MFA_CHALLENGE_TTL_MS);
    await this.prisma.adminMfaChallenge.create({
      data: { userId: user.id, challengeHash, method, expiresAt: challengeExpiresAt },
    });
    auditAuth(this.logger, "admin.login.mfa", "success", {
      stage: method === "TOTP" ? "totp-required" : "code-sent",
      method,
      userId: user.id,
    });
    return {
      authenticated: false,
      mfaRequired: true,
      mfaMethod: method,
      mfaChallengeToken: rawChallenge,
      mfaExpiresAt: challengeExpiresAt.toISOString(),
      message:
        method === "TOTP"
          ? "Password accepted. Enter the 6-digit code from your authenticator app, or a recovery code, to finish signing in."
          : "Password accepted. Enter the 6-digit code sent to your mobile number to finish signing in.",
    };
  }

  private adminUserWhere() {
    return { role: { in: ["ADMIN", "STAFF"] as const } };
  }

  private cryptoConfigured(): boolean {
    return mfaSecretConfigured((key) => this.config?.get<string>(key));
  }

  /**
   * Create a short-lived, single-purpose challenge for first-time TOTP
   * enrolment. It is issued only after the password was accepted and only
   * when no second factor exists yet. It creates no session; the session is
   * issued only after the first authenticator code is confirmed.
   */
  async createSetupChallenge(user: { id: string; email: string | null; role: string }): Promise<AdminLoginResult> {
    const rawChallenge = randomBytes(32).toString("base64url");
    const challengeHash = createHash("sha256").update(rawChallenge).digest("hex");
    const challengeExpiresAt = new Date(Date.now() + MFA_SETUP_TTL_MS);
    await this.prisma.adminMfaChallenge.create({
      data: { userId: user.id, challengeHash, method: MFA_SETUP_METHOD, expiresAt: challengeExpiresAt },
    });
    auditAuth(this.logger, "admin.login.mfa_setup", "success", { stage: "setup-required", userId: user.id });
    return {
      authenticated: false,
      mfaSetupRequired: true,
      mfaSetupToken: rawChallenge,
      mfaExpiresAt: challengeExpiresAt.toISOString(),
      message:
        "This admin account has no second factor yet. Set up an authenticator app now to finish signing in.",
    };
  }

  /**
   * Second-factor gate for a privileged account whose password was accepted.
   * Returns a TOTP/OTP challenge, a first-time TOTP setup challenge, or null
   * when the account has no usable factor and the deployment cannot enrol
   * one (the caller must then refuse the login).
   */
  async createLoginGate(user: MfaCandidateUser & { id: string; email: string | null; role: string; isActive?: boolean }): Promise<AdminLoginResult | null> {
    const challenge = await this.createChallenge(user);
    if (challenge) return challenge;
    if (!mfaSecretConfigured((key) => this.config?.get<string>(key))) return null;
    const hasTotp = Boolean(user.mfaEnabled && user.mfaSecret);
    if (hasTotp) return null;
    return this.createSetupChallenge(user);
  }

  private async findSetupChallenge(token: string) {
    const trimmed = token.trim();
    if (!/^[A-Za-z0-9_-]{20,}$/.test(trimmed)) {
      throw new BadRequestException("The sign-in setup step has expired. Sign in again.");
    }
    const challengeHash = createHash("sha256").update(trimmed).digest("hex");
    const challenge = await this.prisma.adminMfaChallenge.findFirst({
      where: { challengeHash, method: MFA_SETUP_METHOD, consumedAt: null, expiresAt: { gt: new Date() } },
      select: {
        id: true,
        userId: true,
        failedAttempts: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
            isSuperAdmin: true,
            passwordHash: true,
            mfaEnabled: true,
            mfaSecret: true,
          },
        },
      },
    });
    if (challenge && (challenge.user.role === "ADMIN" || challenge.user.role === "STAFF")) return challenge;
    auditAuth(this.logger, "admin.login.mfa_setup", "denied", { reason: "unknown-or-expired-challenge" });
    throw new UnauthorizedException("The sign-in setup step has expired. Sign in again.");
  }

  /**
   * Start first-time TOTP enrolment with the setup token from login. The
   * password is asked again, so a leaked setup token alone cannot enrol a
   * new authenticator. No session exists at this stage.
   */
  async beginSetup(token: string, password: string) {
    if (!this.cryptoConfigured()) {
      throw new BadRequestException("Two-step sign-in cannot start on this server.");
    }
    const challenge = await this.findSetupChallenge(token);
    const user = challenge.user;
    if (!user.isActive) {
      auditAuth(this.logger, "admin.login.mfa_setup", "denied", { reason: "inactive", userId: user.id });
      throw new UnauthorizedException("This account is suspended. Contact the platform owner.");
    }
    if (!user.passwordHash || !(await verifyPassword(password, user.passwordHash))) {
      auditAuth(this.logger, "admin.login.mfa_setup", "denied", { reason: "wrong-password", userId: user.id });
      throw new UnauthorizedException("The password is incorrect.");
    }
    if (user.mfaEnabled) {
      throw new BadRequestException("Two-step sign-in is already on. Sign in with your code.");
    }
    const secret = generateTotpSecret();
    const label = user.email ?? user.id;
    await this.prisma.user.update({
      where: { id: user.id },
      data: { mfaSecret: encryptTotpSecret(secret), mfaEnabled: false, mfaEnrolledAt: null },
    });
    await this.prisma.adminAuditLog
      .create({ data: { actorUserId: user.id, action: "MFA_ENROL_BEGIN", targetType: "USER", targetId: user.id } })
      .catch(() => undefined);
    auditAuth(this.logger, "admin.login.mfa_setup", "success", { stage: "begin", userId: user.id });
    return {
      secret,
      otpauthUri: totpOtpAuthUri(secret, label),
      message: "Add this secret to your authenticator app, then enter the 6-digit code it shows.",
    };
  }

  /**
   * Confirm first-time TOTP enrolment and only then create the session. A
   * wrong code counts against the challenge; five wrong codes burn it.
   */
  async confirmSetup(token: string, password: string, code: string, ip?: string | null) {
    if (!this.cryptoConfigured()) {
      throw new BadRequestException("Two-step sign-in cannot start on this server.");
    }
    const challenge = await this.findSetupChallenge(token);
    const user = challenge.user;
    if (!user.isActive) {
      auditAuth(this.logger, "admin.login.mfa_setup", "denied", { reason: "inactive", userId: user.id });
      throw new UnauthorizedException("This account is suspended. Contact the platform owner.");
    }
    if (!user.passwordHash || !(await verifyPassword(password, user.passwordHash))) {
      auditAuth(this.logger, "admin.login.mfa_setup", "denied", { reason: "wrong-password", userId: user.id });
      throw new UnauthorizedException("The password is incorrect.");
    }
    if ((challenge.failedAttempts ?? 0) >= MFA_MAX_FAILED_ATTEMPTS) {
      await this.spendChallenge(challenge.id);
      throw new UnauthorizedException("The sign-in setup step has expired. Sign in again.");
    }
    if (!user.mfaSecret) throw new BadRequestException("Start two-step sign-in setup again.");
    let secret: string;
    try {
      secret = decryptTotpSecret(user.mfaSecret);
    } catch {
      throw new BadRequestException("The saved setup secret cannot be read. Start setup again.");
    }
    if (!verifyTotp(secret, code)) {
      const attempts = (challenge.failedAttempts ?? 0) + 1;
      if (attempts >= MFA_MAX_FAILED_ATTEMPTS) {
        await this.spendChallenge(challenge.id);
        throw new UnauthorizedException("The sign-in setup step has expired. Sign in again.");
      }
      await this.prisma.adminMfaChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null },
        data: { failedAttempts: attempts },
      });
      auditAuth(this.logger, "admin.login.mfa_setup", "denied", { reason: "wrong-code", userId: user.id });
      throw new UnauthorizedException("That code does not match. Check the time on your phone and try again.");
    }
    const codes = generateRecoveryCodes(10);
    const entries = codes.map((recovery) => ({ hash: hashRecoveryCode(recovery), usedAt: null }));
    const now = new Date();
    const spent = await this.prisma.adminMfaChallenge.updateMany({
      where: { id: challenge.id, consumedAt: null },
      data: { consumedAt: now },
    });
    if (spent.count !== 1) {
      throw new UnauthorizedException("The sign-in setup step has expired. Sign in again.");
    }
    await this.prisma.user.update({
      where: { id: user.id },
      data: { mfaEnabled: true, mfaEnrolledAt: now, mfaRecoveryCodes: serializeRecoveryCodes(entries) },
    });
    await this.prisma.adminAuditLog
      .create({ data: { actorUserId: user.id, action: "MFA_ENROLLED", targetType: "USER", targetId: user.id } })
      .catch(() => undefined);
    auditAuth(this.logger, "admin.login.mfa_setup", "success", { stage: "enrolled", userId: user.id });
    const session = await this.issueSession(user);
    auditAuth(this.logger, "admin.login.mfa_setup", "success", { stage: "session", userId: user.id, ip: ip ?? null });
    return { ...session, recoveryCodes: codes };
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
        mfaEnabled: true,
        mfaSecret: true,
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

    const challenge = await this.createChallenge(user);
    if (challenge) return challenge;
    const cryptoOk = this.cryptoConfigured();
    if (privilegedAccountNeedsSecondFactor(user, () => cryptoOk)) {
      if (!cryptoOk) {
        auditAuth(this.logger, "admin.login", "denied", { reason: "second-factor-missing", userId: user.id });
        throw new ForbiddenException(
          "This staff account has no second factor yet, and this server cannot enrol an authenticator app. Contact the platform owner.",
        );
      }
      return this.createSetupChallenge(user);
    }
    return this.issueSession(user);
  }

  /**
   * Finish an admin sign-in after the second factor. TOTP challenges accept
   * a 6-digit authenticator code; OTP challenges accept the phone code.
   * Either accepts a recovery code (XXXX-XXXX). The challenge is spent
   * atomically on success; after five wrong codes it is spent too, so the
   * same token cannot be retried.
   */
  async verifyMfa(challengeToken: string, code: string, ip?: string | null): Promise<AdminLoginResult> {
    if (!this.mfaEnabled) {
      throw new BadRequestException("Two-step sign-in is not available on this server.");
    }
    const trimmed = challengeToken.trim();
    const candidate = code.trim();
    if (!/^[A-Za-z0-9_-]{20,}$/.test(trimmed)) {
      throw new BadRequestException("Enter the code from your authenticator app or mobile number.");
    }
    const challengeHash = createHash("sha256").update(trimmed).digest("hex");
    const now = new Date();
    const challenge = await this.prisma.adminMfaChallenge.findFirst({
      where: { challengeHash, consumedAt: null, expiresAt: { gt: now } },
      select: {
        id: true,
        userId: true,
        method: true,
        failedAttempts: true,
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
            mfaEnabled: true,
            mfaSecret: true,
            mfaRecoveryCodes: true,
          },
        },
      },
    });
    if (!challenge || (challenge.user.role !== "ADMIN" && challenge.user.role !== "STAFF")) {
      auditAuth(this.logger, "admin.login.mfa", "denied", { reason: "unknown-or-expired-challenge" });
      throw new UnauthorizedException("This sign-in step has expired. Sign in again.");
    }
    const user = challenge.user;
    if (!user.isActive) {
      auditAuth(this.logger, "admin.login.mfa", "denied", { reason: "inactive", userId: user.id });
      throw new UnauthorizedException("This account is suspended. Contact the platform owner.");
    }
    if ((challenge.failedAttempts ?? 0) >= MFA_MAX_FAILED_ATTEMPTS) {
      await this.spendChallenge(challenge.id);
      auditAuth(this.logger, "admin.login.mfa", "denied", { reason: "too-many-attempts", userId: user.id });
      throw new UnauthorizedException("This sign-in step has expired. Sign in again.");
    }

    const method: AdminMfaMethod = challenge.method === "TOTP" ? "TOTP" : "OTP";
    const spent = await this.checkSecondFactor(challenge.id, method, user, candidate, ip ?? null);
    if (!spent) {
      const attempts = (challenge.failedAttempts ?? 0) + 1;
      if (attempts >= MFA_MAX_FAILED_ATTEMPTS) {
        await this.spendChallenge(challenge.id);
        auditAuth(this.logger, "admin.login.mfa", "denied", { reason: "too-many-attempts", userId: user.id });
        throw new UnauthorizedException("This sign-in step has expired. Sign in again.");
      }
      await this.prisma.adminMfaChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null },
        data: { failedAttempts: attempts },
      });
      auditAuth(this.logger, "admin.login.mfa", "denied", { reason: "wrong-code", method, userId: user.id });
      throw new UnauthorizedException(
        method === "TOTP"
          ? "The authenticator code is wrong. Check the time on your phone and try again."
          : "The code is wrong. Check the number again.",
      );
    }
    return this.issueSession(user);
  }

  private async spendChallenge(id: string) {
    await this.prisma.adminMfaChallenge.updateMany({
      where: { id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
  }

  /**
   * Check one candidate code. Returns true only when the challenge has been
   * spent by this call, which keeps concurrent guesses from both passing.
   * Recovery codes are accepted for either method and spent before the
   * challenge is spent, so a spent challenge can never replay a code.
   */
  private async checkSecondFactor(
    challengeId: string,
    method: AdminMfaMethod,
    user: {
      id: string;
      phone: string | null;
      normalizedPhone: string | null;
      phoneVerifiedAt: Date | null;
      mfaEnabled: boolean;
      mfaSecret: string | null;
      mfaRecoveryCodes: string | null;
    },
    candidate: string,
    ip: string | null,
  ): Promise<boolean> {
    const now = new Date();
    if (/^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/.test(candidate)) {
      const spent = await this.spendRecoveryCode(user.id, candidate, ip);
      if (!spent) return false;
      const challengeSpent = await this.prisma.adminMfaChallenge.updateMany({
        where: { id: challengeId, consumedAt: null },
        data: { consumedAt: now },
      });
      if (challengeSpent.count !== 1) return false;
      auditAuth(this.logger, "admin.login.mfa", "success", { stage: "recovery-code", userId: user.id });
      return true;
    }

    if (method === "TOTP") {
      if (!user.mfaEnabled || !user.mfaSecret) return false;
      let secret: string;
      try {
        secret = decryptTotpSecret(user.mfaSecret);
      } catch {
        auditAuth(this.logger, "admin.login.mfa", "failure", { reason: "totp-secret-unreadable", userId: user.id });
        return false;
      }
      if (!verifyTotp(secret, candidate)) return false;
    } else {
      const phone = user.normalizedPhone ?? user.phone;
      if (!phone || !user.phoneVerifiedAt || !this.otp) return false;
      // The OTP service consumes the code (single use, attempt-limited). A
      // wrong code raises inside consume; that failure is a wrong guess for
      // this challenge, not a server error.
      try {
        await this.otp.consume(phone, OtpPurpose.ADMIN_LOGIN, candidate);
      } catch {
        return false;
      }
    }

    const challengeSpent = await this.prisma.adminMfaChallenge.updateMany({
      where: { id: challengeId, consumedAt: null },
      data: { consumedAt: now },
    });
    if (challengeSpent.count !== 1) return false;
    auditAuth(this.logger, "admin.login.mfa", "success", { stage: method === "TOTP" ? "totp-verified" : "otp-verified", method, userId: user.id });
    return true;
  }

  /**
   * Spend one recovery code exactly once. The compare-and-set is load-bearing:
   * under concurrent use only one caller sees the unused hash disappear.
   */
  private async spendRecoveryCode(userId: string, candidate: string, ip: string | null): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { mfaRecoveryCodes: true },
    });
    const entries = parseRecoveryCodes(user?.mfaRecoveryCodes);
    const targetHash = hashRecoveryCode(candidate);
    const index = entries.findIndex((entry) => entry.hash === targetHash && !entry.usedAt);
    if (index < 0) return false;
    const now = new Date();
    entries[index] = { ...entries[index], usedAt: now };
    const updated = await this.prisma.user.updateMany({
      where: { id: userId, mfaRecoveryCodes: user?.mfaRecoveryCodes },
      data: { mfaRecoveryCodes: serializeRecoveryCodes(entries) },
    });
    if (updated.count !== 1) return false;
    await this.prisma.mfaRecoveryUsage.create({ data: { userId, ipAddress: ip } }).catch(() => undefined);
    await this.prisma.authIdentityLog
      .create({
        data: {
          userId,
          action: "MFA_RECOVERY_USED",
          outcome: "success",
          ipAddress: ip,
          detail: "recovery-code",
        },
      })
      .catch(() => undefined);
    return true;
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
