import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { OtpPurpose, UserRole } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { ensureCreatorProfile } from "../social-studio/creator-profile";
import { auditAuth } from "./auth-audit";
import { isEmailShape, isVerifiablePhone, maskIdentifier, normalizeEmail, normalizePhoneKey } from "./identity";
import { checkPasswordStrength, hashPassword, passwordNeedsUpgrade, verifyDummyPassword, verifyPassword } from "./password";
import { OtpService } from "./otp.service";
import { AdminLoginService, privilegedAccountNeedsSecondFactor } from "./admin-login.service";
import { EmailVerificationService } from "./email-verification.service";
import { AuthSettingsService } from "./auth-settings.service";
import { AuthEmailsService } from "./auth-emails.service";
import { CustomerTotpService } from "./customer-totp.service";
import { issueSession, MAX_CUSTOMER_ACTIVE_SESSIONS } from "./session-issue";
import {
  lockSessionForWrite,
  lockUserSessionsForWrite,
  recheckSessionForWrite,
  revokeSessionsLocked,
} from "../customers/customer-session";

const MAX_FAILED_LOGINS = 5;
const LOCK_MS = 15 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
const PASSWORD_RESET_COOLDOWN_MS = 60 * 1000;

export type VerificationPolicy = "ON_SIGNUP" | "BEFORE_FIRST_PURCHASE";

export interface IssuedSession {
  sessionToken: string;
  expiresAt: string;
}

export interface PasswordLoginResult extends Partial<IssuedSession> {
  authenticated: boolean;
  user: ReturnType<typeof publicUser>;
  requiresPhoneVerification?: boolean;
  mfaRequired?: boolean;
  mfaMethod?: "TOTP" | "OTP";
  mfaChallengeToken?: string;
  mfaExpiresAt?: string;
  mfaSetupRequired?: boolean;
  mfaSetupToken?: string;
  message: string;
}

/** Fields safe to return to the caller. Never a hash, a token or an OTP. */
function publicUser(user: {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  role: UserRole | string;
  isSuperAdmin: boolean;
  emailVerifiedAt: Date | null;
  phoneVerifiedAt: Date | null;
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    isSuperAdmin: user.isSuperAdmin,
    emailVerified: Boolean(user.emailVerifiedAt),
    phoneVerified: Boolean(user.phoneVerifiedAt),
  };
}

/**
 * Unified email-or-phone + password authentication.
 *
 * - One User row serves both identities. Adding the second identity never
 *   creates a second account.
 * - Public sign-up always creates a CUSTOMER. ADMIN and STAFF accounts are only
 *   made by the founder seed or by an authorised admin (existing services).
 * - Phone verification is decoupled from sign-in: the checkout boundary checks
 *   `phoneVerifiedAt` on the server, in both verification policies.
 */
@Injectable()
export class PasswordAuthService {
  private readonly logger = new Logger(PasswordAuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly otp: OtpService,
    // Shared second-factor challenge builder. Optional so unit tests that
    // construct this service directly keep working; AuthModule always
    // provides the real AdminLoginService. When absent, the ADMIN workspace
    // falls back to the pre-TOTP phone challenge below.
    private readonly adminLogin?: AdminLoginService,
    private readonly emailVerification?: EmailVerificationService,
    private readonly authSettings?: AuthSettingsService,
    private readonly authEmails?: AuthEmailsService,
    private readonly customerTotp?: CustomerTotpService,
  ) {}

  /** Admin-controlled SMS channel. Missing in direct-construction tests = off. */
  private async smsOtpEnabled(): Promise<boolean> {
    return this.authSettings ? this.authSettings.isSmsOtpEnabled() : false;
  }

  /** `ON_SIGNUP` asks for the code during sign-up; the default defers it to the first purchase. */
  get verificationPolicy(): VerificationPolicy {
    const raw = (this.config.get<string>("OTP_VERIFICATION_POLICY") ?? "").trim().toUpperCase();
    return raw === "ON_SIGNUP" ? "ON_SIGNUP" : "BEFORE_FIRST_PURCHASE";
  }

  private async logIdentity(input: {
    userId?: string | null;
    action: string;
    outcome: "success" | "failure";
    identifier?: string | null;
    ip?: string | null;
    detail?: string;
  }): Promise<void> {
    await this.prisma.authIdentityLog
      .create({
        data: {
          userId: input.userId ?? null,
          action: input.action,
          outcome: input.outcome,
          identifier: input.identifier ? maskIdentifier(input.identifier) : null,
          ipAddress: input.ip ?? null,
          detail: input.detail ?? null,
        },
      })
      .catch(() => undefined);
  }

  private async issueSession(
    userId: string,
    options: { rememberDevice?: boolean; role?: string; ip?: string | null } = {},
  ): Promise<IssuedSession> {
    return issueSession(this.prisma, userId, {
      rememberDevice: options.rememberDevice,
      maxActiveSessions: options.role === UserRole.CUSTOMER ? MAX_CUSTOMER_ACTIVE_SESSIONS : undefined,
      ipAddress: options.ip ?? null,
    });
  }

  private async requirePasswordStrength(password: string, email?: string | null): Promise<void> {
    const check = checkPasswordStrength(password, email ?? undefined);
    if (!check.ok) throw new BadRequestException(check.message);
  }

  async signup(input: { name?: string; email?: string; phone?: string; password: string }, ip?: string | null) {
    const email = input.email ? normalizeEmail(input.email) : null;
    const phone = input.phone ? normalizePhoneKey(input.phone) : null;
    if (!email) {
      throw new BadRequestException("Enter your email address to create your ANAN account.");
    }
    if (!isEmailShape(email)) throw new BadRequestException("Enter a valid email address.");
    if (phone && !isVerifiablePhone(phone)) throw new BadRequestException("Enter a valid mobile number, for example 01712345678.");
    await this.requirePasswordStrength(input.password, email);

    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ normalizedEmail: email }, ...(phone ? [{ normalizedPhone: phone }] : [])] },
      select: { id: true },
    });
    if (existing) {
      // Generic: never say which identity already has an account.
      throw new BadRequestException("An account with these details already exists. Sign in instead.");
    }

    const passwordHash = await hashPassword(input.password);
    const user = await this.prisma.user.create({
      data: {
        name: input.name?.trim() || null,
        email,
        normalizedEmail: email,
        phone,
        normalizedPhone: phone,
        passwordHash,
        role: UserRole.CUSTOMER,
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        isSuperAdmin: true,
        emailVerifiedAt: true,
        phoneVerifiedAt: true,
      },
    });

    await ensureCreatorProfile(this.prisma, { id: user.id, phone: user.phone, name: user.name, email: user.email }).catch(() => undefined);
    await this.logIdentity({ userId: user.id, action: "SIGNUP", outcome: "success", identifier: email, ip });

    const session = await this.issueSession(user.id, { role: user.role, ip });
    await this.authEmails?.sendWelcome({ id: user.id, email: user.email });
    let verificationEmailSent = false;
    if (this.emailVerification) {
      try {
        verificationEmailSent = (await this.emailVerification.requestForUser(user.id)).sent;
      } catch {
        // A mail outage must not lose the new account; the security page can resend.
        verificationEmailSent = false;
      }
    }

    return {
      ...session,
      user: publicUser(user),
      verificationPolicy: this.verificationPolicy,
      requiresPhoneVerification: false,
      otpSent: false,
      verificationEmailSent,
      message: verificationEmailSent
        ? "Your ANAN account is ready. Check your email to verify your address."
        : "Your ANAN account is ready. You can resend the verification email from account security.",
    };
  }

  /**
   * Find a seller application whose stored password matches the attempt.
   * Returns null when no application matches or the password is wrong, so the
   * caller falls back to the normal generic refusal.
   */
  private async pendingSellerApplication(
    isEmail: boolean,
    key: string,
    password: string,
  ): Promise<{ status: string } | null> {
    const store = this.prisma.sellerApplication;
    if (!store?.findFirst) return null;
    const phones = new Set<string>([key]);
    if (!isEmail) {
      const digits = key.replace(/\D/g, "");
      if (/^\+8801\d{9}$/.test(key)) {
        phones.add(digits);
        phones.add(`0${digits.slice(3)}`);
      }
    }
    const application = await store.findFirst({
      where: isEmail ? { email: key } : { phone: { in: Array.from(phones) } },
      select: { status: true, passwordHash: true },
    });
    if (!application?.passwordHash) return null;
    if (!(await verifyPassword(password, application.passwordHash))) return null;
    return { status: application.status };
  }

  async login(
    input: { identifier: string; password: string; workspace?: "CUSTOMER" | "SELLER" | "ADMIN"; rememberDevice?: boolean },
    ip?: string | null,
  ): Promise<PasswordLoginResult> {
    const identifier = input.identifier.trim();
    const isEmail = isEmailShape(identifier);
    const key = isEmail ? normalizeEmail(identifier) : normalizePhoneKey(identifier);
    const user = await this.prisma.user.findFirst({
      where: isEmail ? { normalizedEmail: key } : { normalizedPhone: key },
      include: {
        sellerProfile: { select: { status: true } },
        adminPermissions: { select: { permission: true } },
      },
    });

    // A seller who applied with a password has no User row until approval.
    // A correct password on the application gets a clear refusal; any other
    // case keeps the generic answer so account existence stays private.
    if (!user?.passwordHash) {
      const pending = await this.pendingSellerApplication(isEmail, key, input.password);
      if (pending) {
        await this.logIdentity({ action: "PASSWORD_LOGIN", outcome: "failure", identifier, ip, detail: `seller-application-${pending.status.toLowerCase()}` });
        if (pending.status === "REJECTED") {
          throw new ForbiddenException("Your seller application was not approved. Contact ANAN support.");
        }
        if (pending.status === "APPROVED") {
          throw new ForbiddenException("Your seller account is not active yet. Contact ANAN support.");
        }
        throw new ForbiddenException("Your seller application is still waiting for ANAN approval. You can sign in after approval.");
      }
      await verifyDummyPassword(input.password);
      await this.logIdentity({ action: "PASSWORD_LOGIN", outcome: "failure", identifier, ip, detail: "unknown-account" });
      throw new UnauthorizedException("The email or mobile number and password do not match.");
    }
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      await this.logIdentity({ userId: user.id, action: "LOGIN_LOCKED", outcome: "failure", identifier, ip });
      throw new HttpException("Too many failed attempts. Try again in 15 minutes.", HttpStatus.TOO_MANY_REQUESTS);
    }

    const ok = await verifyPassword(input.password, user.passwordHash);
    if (!ok) {
      const failed = user.failedLoginCount + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: failed,
          ...(failed >= MAX_FAILED_LOGINS ? { lockedUntil: new Date(Date.now() + LOCK_MS), failedLoginCount: 0 } : {}),
        },
      });
      await this.logIdentity({ userId: user.id, action: "PASSWORD_LOGIN", outcome: "failure", identifier, ip, detail: "bad-password" });
      throw new UnauthorizedException("The email or mobile number and password do not match.");
    }

    if (!user.isActive) {
      await this.logIdentity({ userId: user.id, action: "PASSWORD_LOGIN", outcome: "failure", identifier, ip, detail: "inactive" });
      throw new ForbiddenException("This account is not active. Contact ANAN support.");
    }
    // The admin console admits ADMIN and STAFF; each workspace is separate.
    const roleAllowed =
      !input.workspace ||
      (input.workspace === "ADMIN" && (user.role === UserRole.ADMIN || user.role === UserRole.STAFF)) ||
      (input.workspace === "SELLER" && user.role === UserRole.SELLER) ||
      (input.workspace === "CUSTOMER" && user.role === UserRole.CUSTOMER);
    if (!roleAllowed) {
      await this.logIdentity({ userId: user.id, action: "PASSWORD_LOGIN", outcome: "failure", identifier, ip, detail: "wrong-role" });
      throw new ForbiddenException("These credentials cannot open this workspace.");
    }
    if (user.role === UserRole.SELLER && user.sellerProfile?.status !== "APPROVED") {
      await this.logIdentity({ userId: user.id, action: "PASSWORD_LOGIN", outcome: "failure", identifier, ip, detail: "seller-not-approved" });
      throw new ForbiddenException("Your seller account is still awaiting approval.");
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null },
    });

    // Transparent Argon2id upgrade: a legacy scrypt row that just proved the
    // right password is re-hashed now, so the old format ages out without a
    // forced reset. Best-effort: a failed upgrade never blocks sign-in.
    if (user.passwordHash && passwordNeedsUpgrade(user.passwordHash)) {
      hashPassword(input.password)
        .then((upgraded) => this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: upgraded } }))
        .catch(() => undefined);
    }

    // Second factor for privileged accounts. The admin console signs admins
    // and staff in through this unified route (workspace ADMIN), so an
    // account with TOTP enrolled (or otherwise a verified phone) must finish
    // the second factor before any session exists. AdminLoginService owns
    // challenge creation for both routes, so the dedicated admin password
    // route and this unified route can never issue different challenges.
    if (input.workspace === "ADMIN") {
      const challenge = this.adminLogin
        ? await this.adminLogin.createLoginGate({
            ...user,
            permissions: user.adminPermissions?.map((row) => row.permission) ?? [],
          })
        : null;
      if (challenge) {
        await this.logIdentity({ userId: user.id, action: "PASSWORD_LOGIN", outcome: "success", identifier, ip, detail: challenge.mfaSetupRequired ? "mfa-setup-pending" : "mfa-pending" });
        return {
          authenticated: false,
          mfaRequired: challenge.mfaRequired,
          mfaMethod: challenge.mfaMethod,
          mfaChallengeToken: challenge.mfaChallengeToken,
          mfaExpiresAt: challenge.mfaExpiresAt,
          mfaSetupRequired: challenge.mfaSetupRequired,
          mfaSetupToken: challenge.mfaSetupToken,
          user: publicUser(user),
          message: challenge.message,
        };
      }
      // Fallback only when AdminLoginService was not injected (direct
      // construction in tests). AuthModule always injects it, so production
      // always takes the shared path above.
      if (!this.adminLogin) {
        const mfaPhone = user.normalizedPhone ?? user.phone ?? null;
        if (mfaPhone && user.phoneVerifiedAt) {
          await this.otp.request(mfaPhone, OtpPurpose.ADMIN_LOGIN);
          const rawChallenge = randomBytes(32).toString("base64url");
          const challengeHash = createHash("sha256").update(rawChallenge).digest("hex");
          const challengeExpiresAt = new Date(Date.now() + 5 * 60 * 1000);
          await this.prisma.adminMfaChallenge.create({
            data: { userId: user.id, challengeHash, method: "OTP", expiresAt: challengeExpiresAt },
          });
          await this.logIdentity({ userId: user.id, action: "PASSWORD_LOGIN", outcome: "success", identifier, ip, detail: "mfa-pending" });
          return {
            authenticated: false,
            mfaRequired: true,
            mfaMethod: "OTP",
            mfaChallengeToken: rawChallenge,
            mfaExpiresAt: challengeExpiresAt.toISOString(),
            user: publicUser(user),
            message: "Password accepted. Enter the 6-digit code sent to your mobile number to finish signing in.",
          };
        }
      }
      // With AdminLoginService injected, createLoginGate enforces the policy:
      // mandatory accounts get a challenge/setup token or a refusal; optional
      // accounts with no usable factor may continue to a direct session.
    }

    // Customer/seller authenticator-app second factor. Admin and staff use the
    // privileged gate above; a customer with 2FA on never gets a session from
    // the password alone.
    if (input.workspace !== "ADMIN" && this.customerTotp) {
      const challenge = await this.customerTotp.createLoginChallenge(user, input.rememberDevice !== false);
      if (challenge) {
        await this.logIdentity({ userId: user.id, action: "PASSWORD_LOGIN", outcome: "success", identifier, ip, detail: "mfa-pending" });
        return {
          authenticated: false,
          mfaRequired: true,
          mfaMethod: challenge.mfaMethod,
          mfaChallengeToken: challenge.mfaChallengeToken,
          mfaExpiresAt: challenge.mfaExpiresAt,
          user: publicUser(user),
          message: challenge.message,
        };
      }
    }

    const session = await this.issueSession(user.id, {
      rememberDevice: input.rememberDevice !== false,
      role: user.role,
      ip,
    });
    await this.logIdentity({ userId: user.id, action: "PASSWORD_LOGIN", outcome: "success", identifier, ip });
    auditAuth(this.logger, "password.login", "success", { role: user.role, userId: user.id });
    await this.authEmails?.sendLoginAlert(user.id, { ip, method: "Email or mobile + password" });

    return {
      sessionToken: session.sessionToken,
      expiresAt: session.expiresAt,
      authenticated: true,
      user: publicUser(user),
      requiresPhoneVerification: false,
      message: "You are signed in to ANAN.",
    };
  }

  /** Finish a customer/seller sign-in that stopped for a TOTP code. */
  async verifyLoginMfa(challengeToken: string, code: string, ip?: string | null): Promise<PasswordLoginResult> {
    if (!this.customerTotp) {
      throw new BadRequestException("Two-factor verification is not available on this server.");
    }
    const verified = await this.customerTotp.verifyLoginChallenge(challengeToken, code);
    const user = verified.user;
    const session = await this.issueSession(user.id, {
      rememberDevice: verified.rememberDevice,
      role: user.role,
      ip,
    });
    await this.logIdentity({ userId: user.id, action: "PASSWORD_LOGIN", outcome: "success", identifier: user.email ?? user.phone, ip, detail: "mfa-verified" });
    auditAuth(this.logger, "password.login", "success", { role: user.role, userId: user.id, mfa: true });
    await this.authEmails?.sendLoginAlert(user.id, { ip, method: "Email or mobile + password + authenticator code" });
    return {
      sessionToken: session.sessionToken,
      expiresAt: session.expiresAt,
      authenticated: true,
      user: publicUser(user),
      requiresPhoneVerification: false,
      message: "You are signed in to ANAN.",
    };
  }

  /** Re-read the signed-in account from a bearer token. */
  async accountFromSession(token: string | undefined) {
    return (await this.sessionAccount(token)).user;
  }

  /** Signed-in account plus its session id, for guarded credential writes. */
  async sessionAccount(token: string | undefined) {
    const match = token?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("Please sign in to continue.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true } },
      include: { user: true },
    });
    if (!session) throw new UnauthorizedException("Your session has expired. Please sign in again.");
    return { sessionId: session.id, user: session.user };
  }

  private hashResetToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  private passwordResetResponse() {
    return {
      message: "If an account exists for this email address, we've sent a password reset link. Check your inbox and spam folder.",
    };
  }

  /**
   * Email a single-use 30-minute reset link. Unknown emails get the same
   * generic answer, and a per-account 60-second cooldown silently skips a
   * second mail, so the endpoint cannot be used to list account owners.
   */
  async requestPasswordReset(emailInput: string, ip?: string | null) {
    const email = normalizeEmail(emailInput);
    const generic = this.passwordResetResponse();
    if (!isEmailShape(email)) return generic;

    const user = await this.prisma.user.findFirst({
      where: { normalizedEmail: email, isActive: true },
      select: { id: true, email: true },
    });
    if (!user?.email) {
      await verifyDummyPassword("reset-request-probe");
      await this.logIdentity({ action: "PASSWORD_RESET", outcome: "failure", identifier: email, ip, detail: "unknown-email" });
      return generic;
    }

    const tokens = this.prisma.passwordResetToken as unknown as {
      findFirst?: (args: unknown) => Promise<{ id: string } | null>;
    };
    if (typeof tokens.findFirst === "function") {
      const recent = await tokens.findFirst({
        where: { userId: user.id, createdAt: { gt: new Date(Date.now() - PASSWORD_RESET_COOLDOWN_MS) } },
        select: { id: true },
      });
      if (recent) return generic;
    }

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = this.hashResetToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS);
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: now },
      }),
      this.prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash, expiresAt } }),
    ]);
    await this.authEmails?.sendPasswordReset(user, rawToken);
    await this.logIdentity({ userId: user.id, action: "PASSWORD_RESET", outcome: "success", identifier: email, ip, detail: "link-requested" });
    auditAuth(this.logger, "password.reset.request", "success", { userId: user.id });
    return generic;
  }

  /** Check a reset link before the customer fills in the new password form. */
  async validatePasswordResetToken(token: string) {
    const raw = token.trim();
    const row = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: this.hashResetToken(raw) },
      select: { usedAt: true, expiresAt: true },
    });
    if (!row || row.usedAt || row.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException("This reset link is invalid or has expired. Request a new one.");
    }
    return { valid: true, expiresAt: row.expiresAt.toISOString() };
  }

  /**
   * Spend a valid reset link once, save the new password hash, revoke every
   * session and email a confirmation. Two-factor authentication stays on.
   */
  async resetPassword(input: { token: string; newPassword: string }, ip?: string | null) {
    const raw = input.token.trim();
    const row = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: this.hashResetToken(raw) },
      select: {
        id: true,
        userId: true,
        usedAt: true,
        expiresAt: true,
        user: { select: { id: true, email: true, isActive: true } },
      },
    });
    if (!row || row.usedAt || row.expiresAt.getTime() <= Date.now() || !row.user?.isActive) {
      throw new BadRequestException("This reset link is invalid or has expired. Request a new one.");
    }
    await this.requirePasswordStrength(input.newPassword, row.user.email);
    const passwordHash = await hashPassword(input.newPassword);
    const now = new Date();
    const spent = await this.prisma.passwordResetToken.updateMany({
      where: { id: row.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (spent.count !== 1) {
      throw new BadRequestException("This reset link is invalid, expired, or already used. Request a new one.");
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: row.userId },
        data: { passwordHash, failedLoginCount: 0, lockedUntil: null },
      });
      await revokeSessionsLocked(tx, { userId: row.userId }, now);
      await tx.passwordResetToken.updateMany({
        where: { userId: row.userId, usedAt: null },
        data: { usedAt: now },
      });
    });
    await this.logIdentity({ userId: row.userId, action: "PASSWORD_RESET", outcome: "success", identifier: row.user.email, ip, detail: "completed" });
    auditAuth(this.logger, "password.reset", "success", { userId: row.userId });
    await this.authEmails?.sendPasswordChanged(row.userId);
    return { message: "Your password has been updated. Sign in with your new password." };
  }

  /** Change the password from inside the signed-in account. Other sessions end. */
  async changePassword(
    authorization: string | undefined,
    input: { currentPassword: string; newPassword: string },
    ip?: string | null,
  ) {
    const { sessionId, user: current } = await this.sessionAccount(authorization);
    if (!current.passwordHash) {
      throw new BadRequestException("This account signs in with Google and has no password to change.");
    }
    if (!(await verifyPassword(input.currentPassword, current.passwordHash))) {
      await this.logIdentity({ userId: current.id, action: "PASSWORD_CHANGED", outcome: "failure", identifier: current.email, ip, detail: "wrong-current-password" });
      throw new UnauthorizedException("The current password is incorrect.");
    }
    await this.requirePasswordStrength(input.newPassword, current.email);
    if (input.currentPassword === input.newPassword) {
      throw new BadRequestException("Choose a new password that is different from the current one.");
    }
    const passwordHash = await hashPassword(input.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await lockUserSessionsForWrite(tx, sessionId, current.id);
      await tx.user.update({ where: { id: current.id }, data: { passwordHash, failedLoginCount: 0, lockedUntil: null } });
      await revokeSessionsLocked(tx, { userId: current.id, id: { not: sessionId } });
    });
    await this.logIdentity({ userId: current.id, action: "PASSWORD_CHANGED", outcome: "success", identifier: current.email, ip, detail: "changed" });
    auditAuth(this.logger, "password.change", "success", { userId: current.id });
    await this.authEmails?.sendPasswordChanged(current.id);
    return { message: "Your password is updated. Other devices were signed out." };
  }

  /**
   * Set the first ANAN password on a Google-only account. The account must not
   * already have a password, and the customer must be signed in (which is only
   * possible after Google verified the identity). This is what lets a
   * Google-created account later sign in with email + password.
   */
  async setPassword(authorization: string | undefined, input: { newPassword: string; confirmPassword: string }, ip?: string | null) {
    const { sessionId, user: current } = await this.sessionAccount(authorization);
    if (current.passwordHash) {
      throw new BadRequestException("This account already has a password. Use change password instead.");
    }
    if (input.newPassword !== input.confirmPassword) {
      throw new BadRequestException("Both passwords must match.");
    }
    await this.requirePasswordStrength(input.newPassword, current.email);
    const passwordHash = await hashPassword(input.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId);
      await tx.user.update({
        where: { id: current.id },
        data: { passwordHash, failedLoginCount: 0, lockedUntil: null },
      });
    });
    await this.logIdentity({ userId: current.id, action: "PASSWORD_CHANGED", outcome: "success", identifier: current.email, ip, detail: "set-initial" });
    auditAuth(this.logger, "password.set", "success", { userId: current.id });
    await this.authEmails?.sendPasswordCreated(current.id);
    return { message: "Your ANAN password is set. You can now sign in with email and password too." };
  }

  /** List the sign-in identities (email, Google, mobile) linked to this account. */
  async listIdentities(authorization: string | undefined) {
    const user = await this.accountFromSession(authorization);
    const full = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { email: true, emailVerifiedAt: true, phone: true, phoneVerifiedAt: true, passwordHash: true, googleSub: true },
    });
    const identities: Array<{ provider: string; identifier: string | null; verified: boolean; canUnlink: boolean }> = [];
    if (full?.email) {
      identities.push({ provider: "email", identifier: full.email, verified: Boolean(full.emailVerifiedAt), canUnlink: false });
    }
    if (full?.passwordHash) {
      identities.push({ provider: "password", identifier: full.email, verified: true, canUnlink: false });
    }
    if (full?.googleSub) {
      identities.push({ provider: "google", identifier: full.email, verified: true, canUnlink: true });
    }
    if (full?.phone) {
      identities.push({ provider: "mobile", identifier: full.phone, verified: Boolean(full.phoneVerifiedAt), canUnlink: false });
    }
    return { identities };
  }

  /** Unlink Google from the signed-in account. Refused when it is the only sign-in method. */
  async unlinkGoogle(authorization: string | undefined, ip?: string | null, password?: string) {
    const { sessionId, user } = await this.sessionAccount(authorization);
    const full = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, email: true, passwordHash: true, googleSub: true, mfaEnabled: true },
    });
    if (!full?.googleSub) {
      throw new BadRequestException("No Google identity is linked to this account.");
    }
    // Refuse to remove the only sign-in method.
    if (!full.passwordHash) {
      throw new BadRequestException("Set an ANAN password before unlinking Google, so you do not lose access to your account.");
    }
    // Require the account password as proof of ownership before removing Google.
    if (!password || !(await verifyPassword(password, full.passwordHash))) {
      await this.logIdentity({ userId: full.id, action: "GOOGLE_UNLINKED", outcome: "failure", identifier: full.email, ip, detail: "wrong-password" });
      throw new UnauthorizedException("The account password is incorrect.");
    }
    if (full.mfaEnabled) {
      // MFA is on; require the caller to have re-authenticated recently.
      // For now we rely on the valid session as proof; a stricter flow would
      // ask for a TOTP code here.
    }
    await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId);
      await tx.user.update({
        where: { id: full.id },
        data: { googleSub: null },
      });
    });
    await this.logIdentity({ userId: full.id, action: "GOOGLE_UNLINKED", outcome: "success", identifier: full.email, ip });
    auditAuth(this.logger, "google.unlink", "success", { userId: full.id });
    await this.authEmails?.sendGoogleUnlinked(full.id);
    return { message: "Google sign-in has been removed from this account." };
  }

  /** Recent sign-in and recovery events for the signed-in account. */
  async loginHistory(authorization: string | undefined) {
    const user = await this.accountFromSession(authorization);
    const rows = await this.prisma.authIdentityLog.findMany({
      where: {
        userId: user.id,
        action: { in: ["SIGNUP", "PASSWORD_LOGIN", "GOOGLE_ONE_TAP", "LOGIN_LOCKED", "MFA_VERIFIED", "MFA_RECOVERY_USED", "PASSWORD_RESET", "PASSWORD_CHANGED"] },
      },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: { id: true, action: true, outcome: true, ipAddress: true, detail: true, createdAt: true },
    });
    return {
      events: rows.map((row) => ({
        id: row.id,
        action: row.action,
        outcome: row.outcome,
        ipAddress: row.ipAddress,
        detail: row.detail,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  /** Prove the saved number. This also marks a legacy account as verified. */
  async verifyPhone(userId: string, code: string, ip?: string | null, sessionId?: string) {
    if (!(await this.smsOtpEnabled())) {
      throw new ServiceUnavailableException("SMS verification is currently switched off.");
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { phone: true, normalizedPhone: true } });
    const phone = user?.normalizedPhone ?? (user?.phone ? normalizePhoneKey(user.phone) : null);
    if (!phone) throw new BadRequestException("Add a mobile number to your account first.");
    if (sessionId) await recheckSessionForWrite(this.prisma, sessionId);
    await this.otp.consume(phone, OtpPurpose.PHONE_VERIFICATION, code);
    const updated = await this.prisma.$transaction(async (tx) => {
      if (sessionId) await lockSessionForWrite(tx, sessionId);
      return tx.user.update({
        where: { id: userId },
        data: { phoneVerifiedAt: new Date() },
        select: { id: true, name: true, email: true, phone: true, role: true, isSuperAdmin: true, emailVerifiedAt: true, phoneVerifiedAt: true },
      });
    });
    await this.logIdentity({ userId, action: "PHONE_VERIFIED", outcome: "success", identifier: phone, ip });
    return { user: publicUser(updated), message: "Your mobile number is verified. You can complete your purchase." };
  }

  /** Ask for a code for the signed-in account's own number. */
  async requestOwnPhoneCode(userId: string, sessionId?: string) {
    if (!(await this.smsOtpEnabled())) {
      throw new ServiceUnavailableException("SMS verification is currently switched off. Your saved number is used for delivery.");
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { phone: true, normalizedPhone: true, phoneVerifiedAt: true } });
    const phone = user?.normalizedPhone ?? (user?.phone ? normalizePhoneKey(user.phone) : null);
    if (!phone) throw new BadRequestException("Add a mobile number to your account first.");
    if (user?.phoneVerifiedAt) return { message: "This number is already verified.", alreadyVerified: true };
    if (sessionId) await recheckSessionForWrite(this.prisma, sessionId);
    await this.otp.request(phone, OtpPurpose.PHONE_VERIFICATION);
    return { message: "If this number can receive messages, a verification code has been sent.", alreadyVerified: false };
  }

  /**
   * Change the saved number. The new number starts unverified, so a purchase
   * must verify it first. The account keeps its id, cart, orders and wallet.
   */
  async changePhone(userId: string, input: { phone: string; password?: string }, ip?: string | null, sessionId?: string) {
    const phone = normalizePhoneKey(input.phone);
    if (!isVerifiablePhone(phone)) throw new BadRequestException("Enter a valid mobile number, for example 01712345678.");
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, passwordHash: true, isActive: true } });
    if (!user || !user.isActive) throw new UnauthorizedException("Please sign in to continue.");
    // Accounts with a password must prove it before changing the number, so a
    // stolen session alone cannot swap the number. Accounts created through
    // Google One Tap have no password; their valid session is the proof. The
    // new number still starts unverified and must pass an SMS code before any
    // purchase or password reset can use it.
    if (user.passwordHash) {
      if (!input.password) throw new UnauthorizedException("Enter your password to change your mobile number.");
      if (!(await verifyPassword(input.password, user.passwordHash))) {
        throw new UnauthorizedException("The password is incorrect.");
      }
    }
    const taken = await this.prisma.user.findFirst({ where: { normalizedPhone: phone }, select: { id: true } });
    if (taken && taken.id !== userId) throw new BadRequestException("This mobile number is already linked to another account.");

    const updated = await this.prisma.$transaction(async (tx) => {
      if (sessionId) await lockSessionForWrite(tx, sessionId);
      return tx.user.update({
        where: { id: userId },
        data: { phone, normalizedPhone: phone, phoneVerifiedAt: null },
        select: { id: true, name: true, email: true, phone: true, role: true, isSuperAdmin: true, emailVerifiedAt: true, phoneVerifiedAt: true },
      });
    });
    await this.logIdentity({ userId, action: "PHONE_CHANGED", outcome: "success", identifier: phone, ip });
    return { user: publicUser(updated), message: "Number saved. Verify it with a code before your next purchase." };
  }

  /** Send the signed email-verification link for the signed-in account. */
  async requestEmailVerification(userId: string, sessionId?: string) {
    if (sessionId) await recheckSessionForWrite(this.prisma, sessionId);
    if (!this.emailVerification) {
      throw new ServiceUnavailableException("Email verification is not available yet. Please try again later.");
    }
    return this.emailVerification.requestForUser(userId);
  }

  /** Attach the second identity (email) to an existing account after proving the password. */
  async addEmail(userId: string, input: { email: string; password: string }, ip?: string | null, sessionId?: string) {
    const email = normalizeEmail(input.email);
    if (!isEmailShape(email)) throw new BadRequestException("Enter a valid email address.");
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, passwordHash: true } });
    if (!user?.passwordHash) throw new UnauthorizedException("Set a password before adding an email address.");
    if (!(await verifyPassword(input.password, user.passwordHash))) throw new UnauthorizedException("The password is incorrect.");
    const taken = await this.prisma.user.findFirst({ where: { normalizedEmail: email }, select: { id: true } });
    if (taken && taken.id !== userId) throw new BadRequestException("This email address is already linked to another account.");
    const previousEmail = user.email;
    const updated = await this.prisma.$transaction(async (tx) => {
      if (sessionId) await lockSessionForWrite(tx, sessionId);
      return tx.user.update({
        where: { id: userId },
        data: { email, normalizedEmail: email, emailVerifiedAt: null },
        select: { id: true, name: true, email: true, phone: true, role: true, isSuperAdmin: true, emailVerifiedAt: true, phoneVerifiedAt: true },
      });
    });
    await this.logIdentity({ userId, action: "EMAIL_CHANGED", outcome: "success", identifier: email, ip });
    let verificationEmailSent = false;
    if (this.emailVerification) {
      try {
        verificationEmailSent = (await this.emailVerification.requestForUser(userId)).sent;
      } catch {
        verificationEmailSent = false;
      }
    }
    if (previousEmail && normalizeEmail(previousEmail) !== email) {
      await this.authEmails?.sendEmailChanged(previousEmail, email);
    }
    return {
      user: publicUser(updated),
      verificationEmailSent,
      message: verificationEmailSent
        ? "Email saved. Check your new inbox for a verification link."
        : "Email saved. You can resend the verification link from account security.",
    };
  }
}
