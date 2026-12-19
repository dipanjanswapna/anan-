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

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_FAILED_LOGINS = 5;
const LOCK_MS = 15 * 60 * 1000;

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
  role: UserRole;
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

  private async issueSession(userId: string): Promise<IssuedSession> {
    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await this.prisma.customerSession.create({ data: { userId, tokenHash, expiresAt } });
    return { sessionToken: rawToken, expiresAt: expiresAt.toISOString() };
  }

  private async requirePasswordStrength(password: string, email?: string | null): Promise<void> {
    const check = checkPasswordStrength(password, email ?? undefined);
    if (!check.ok) throw new BadRequestException(check.message);
  }

  async signup(input: { name?: string; email?: string; phone?: string; password: string }, ip?: string | null) {
    const email = input.email ? normalizeEmail(input.email) : null;
    const phone = input.phone ? normalizePhoneKey(input.phone) : null;
    if (!email && !phone) {
      throw new BadRequestException("Give an email address or a mobile number to create your account.");
    }
    if (email && !isEmailShape(email)) throw new BadRequestException("Enter a valid email address.");
    if (phone && !isVerifiablePhone(phone)) throw new BadRequestException("Enter a valid mobile number, for example 01712345678.");
    await this.requirePasswordStrength(input.password, email);

    const existing = await this.prisma.user.findFirst({
      where: { OR: [...(email ? [{ normalizedEmail: email }] : []), ...(phone ? [{ normalizedPhone: phone }] : [])] },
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
    await this.logIdentity({ userId: user.id, action: "SIGNUP", outcome: "success", identifier: email ?? phone, ip });

    const session = await this.issueSession(user.id);
    const smsEnabled = await this.smsOtpEnabled();
    let otpSent = false;
    if (phone && smsEnabled) {
      // When SMS OTP is on, every customer proves the mobile number at
      // sign-up, whatever the purchase policy says. A delivery failure must
      // not lose the new account: the code screen can ask for another code.
      try {
        await this.otp.request(phone, OtpPurpose.PHONE_VERIFICATION);
        otpSent = true;
      } catch {
        otpSent = false;
      }
    }

    return {
      ...session,
      user: publicUser(user),
      verificationPolicy: this.verificationPolicy,
      requiresPhoneVerification: Boolean(phone) && !user.phoneVerifiedAt && smsEnabled,
      otpSent,
      message: "Your ANAN account is ready.",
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

  async login(input: { identifier: string; password: string; workspace?: "CUSTOMER" | "SELLER" | "ADMIN" }, ip?: string | null): Promise<PasswordLoginResult> {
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

    const session = await this.issueSession(user.id);
    await this.logIdentity({ userId: user.id, action: "PASSWORD_LOGIN", outcome: "success", identifier, ip });
    auditAuth(this.logger, "password.login", "success", { role: user.role, userId: user.id });

    return {
      sessionToken: session.sessionToken,
      expiresAt: session.expiresAt,
      authenticated: true,
      user: publicUser(user),
      requiresPhoneVerification: Boolean(user.phone) && !user.phoneVerifiedAt && (await this.smsOtpEnabled()),
      message: "You are signed in to ANAN.",
    };
  }

  /** Re-read the signed-in account from a bearer token. */
  async accountFromSession(token: string | undefined) {
    const match = token?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("Please sign in to continue.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true } },
      include: { user: true },
    });
    if (!session) throw new UnauthorizedException("Your session has expired. Please sign in again.");
    return session.user;
  }

  /**
   * Find the account behind an email address or a mobile number.
   * Returns the normalised phone, because every reset code goes out as SMS.
   */
  private async resetTarget(identifierInput: string) {
    const identifier = identifierInput.trim();
    if (!identifier) return null;
    const isEmail = isEmailShape(identifier);
    const key = isEmail ? normalizeEmail(identifier) : normalizePhoneKey(identifier);
    const user = await this.prisma.user.findFirst({
      where: { ...(isEmail ? { normalizedEmail: key } : { normalizedPhone: key }), isActive: true },
      select: { id: true, email: true, phone: true, normalizedPhone: true },
    });
    if (!user) return null;
    const phone = user.normalizedPhone ?? (user.phone ? normalizePhoneKey(user.phone) : null);
    if (!phone || !isVerifiablePhone(phone)) return null;
    return { id: user.id, email: user.email, phone };
  }

  async requestPasswordReset(identifier: string, ip?: string | null) {
    if (!(await this.smsOtpEnabled())) {
      throw new ServiceUnavailableException("Password reset by SMS is switched off. Contact ANAN support.");
    }
    // Only an existing password account gets a code; the response is the same
    // either way so the endpoint cannot be used to list account owners.
    const user = await this.resetTarget(identifier);
    const phone = user?.phone ?? normalizePhoneKey(identifier);
    if (user) {
      try {
        await this.otp.request(phone, OtpPurpose.PASSWORD_RESET);
      } catch (error) {
        if (error instanceof HttpException && error.getStatus() === HttpStatus.TOO_MANY_REQUESTS) throw error;
        auditAuth(this.logger, "password.reset.request", "failure", { reason: "delivery-failed" });
      }
    }
    await this.logIdentity({ userId: user?.id, action: "PASSWORD_RESET", outcome: "success", identifier: user?.phone ?? identifier, ip, detail: "code-requested" });
    return { message: "If this number belongs to an account, a reset code has been sent." };
  }

  async resetPassword(input: { identifier: string; code: string; newPassword: string }, ip?: string | null) {
    if (!(await this.smsOtpEnabled())) {
      throw new ServiceUnavailableException("Password reset by SMS is switched off. Contact ANAN support.");
    }
    const user = await this.resetTarget(input.identifier);
    if (!user) throw new BadRequestException("The code is invalid or expired.");
    const phone = user.phone;
    await this.requirePasswordStrength(input.newPassword, user.email);
    await this.otp.consume(phone, OtpPurpose.PASSWORD_RESET, input.code);
    const passwordHash = await hashPassword(input.newPassword);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { passwordHash, failedLoginCount: 0, lockedUntil: null } }),
      this.prisma.customerSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.logIdentity({ userId: user.id, action: "PASSWORD_RESET", outcome: "success", identifier: phone, ip, detail: "completed" });
    return { message: "Your password is changed. Sign in with the new password." };
  }

  /** Prove the saved number. This also marks a legacy account as verified. */
  async verifyPhone(userId: string, code: string, ip?: string | null) {
    if (!(await this.smsOtpEnabled())) {
      throw new ServiceUnavailableException("SMS verification is currently switched off.");
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { phone: true, normalizedPhone: true } });
    const phone = user?.normalizedPhone ?? (user?.phone ? normalizePhoneKey(user.phone) : null);
    if (!phone) throw new BadRequestException("Add a mobile number to your account first.");
    await this.otp.consume(phone, OtpPurpose.PHONE_VERIFICATION, code);
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { phoneVerifiedAt: new Date() },
      select: { id: true, name: true, email: true, phone: true, role: true, isSuperAdmin: true, emailVerifiedAt: true, phoneVerifiedAt: true },
    });
    await this.logIdentity({ userId, action: "PHONE_VERIFIED", outcome: "success", identifier: phone, ip });
    return { user: publicUser(updated), message: "Your mobile number is verified. You can complete your purchase." };
  }

  /** Ask for a code for the signed-in account's own number. */
  async requestOwnPhoneCode(userId: string) {
    if (!(await this.smsOtpEnabled())) {
      throw new ServiceUnavailableException("SMS verification is currently switched off. Your saved number is used for delivery.");
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { phone: true, normalizedPhone: true, phoneVerifiedAt: true } });
    const phone = user?.normalizedPhone ?? (user?.phone ? normalizePhoneKey(user.phone) : null);
    if (!phone) throw new BadRequestException("Add a mobile number to your account first.");
    if (user?.phoneVerifiedAt) return { message: "This number is already verified.", alreadyVerified: true };
    await this.otp.request(phone, OtpPurpose.PHONE_VERIFICATION);
    return { message: "If this number can receive messages, a verification code has been sent.", alreadyVerified: false };
  }

  /**
   * Change the saved number. The new number starts unverified, so a purchase
   * must verify it first. The account keeps its id, cart, orders and wallet.
   */
  async changePhone(userId: string, input: { phone: string; password?: string }, ip?: string | null) {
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

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { phone, normalizedPhone: phone, phoneVerifiedAt: null },
      select: { id: true, name: true, email: true, phone: true, role: true, isSuperAdmin: true, emailVerifiedAt: true, phoneVerifiedAt: true },
    });
    await this.logIdentity({ userId, action: "PHONE_CHANGED", outcome: "success", identifier: phone, ip });
    return { user: publicUser(updated), message: "Number saved. Verify it with a code before your next purchase." };
  }

  /** Send the signed email-verification link for the signed-in account. */
  async requestEmailVerification(userId: string) {
    if (!this.emailVerification) {
      throw new ServiceUnavailableException("Email verification is not available yet. Please try again later.");
    }
    return this.emailVerification.requestForUser(userId);
  }

  /** Attach the second identity (email) to an existing account after proving the password. */
  async addEmail(userId: string, input: { email: string; password: string }, ip?: string | null) {
    const email = normalizeEmail(input.email);
    if (!isEmailShape(email)) throw new BadRequestException("Enter a valid email address.");
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, passwordHash: true } });
    if (!user?.passwordHash) throw new UnauthorizedException("Set a password before adding an email address.");
    if (!(await verifyPassword(input.password, user.passwordHash))) throw new UnauthorizedException("The password is incorrect.");
    const taken = await this.prisma.user.findFirst({ where: { normalizedEmail: email }, select: { id: true } });
    if (taken && taken.id !== userId) throw new BadRequestException("This email address is already linked to another account.");
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { email, normalizedEmail: email, emailVerifiedAt: null },
      select: { id: true, name: true, email: true, phone: true, role: true, isSuperAdmin: true, emailVerifiedAt: true, phoneVerifiedAt: true },
    });
    await this.logIdentity({ userId, action: "EMAIL_CHANGED", outcome: "success", identifier: email, ip });
    return { user: publicUser(updated), message: "Email saved. You can now sign in with it." };
  }
}
