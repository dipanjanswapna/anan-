import { BadRequestException, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { auditAuth } from "./auth-audit";
import { verifyPassword } from "./password";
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

export interface TotpStatusView {
  enrolled: boolean;
  enabled: boolean;
  enrolledAt: string | null;
  recoveryCodesRemaining: number;
}

/**
 * TOTP enrolment and lifecycle for ADMIN/STAFF accounts.
 *
 * Enrolment is two steps on purpose: `begin` stores an encrypted secret with
 * `mfaEnabled=false` and hands back the otpauth URI plus the plaintext
 * secret for manual entry; `confirm` only flips `mfaEnabled` after the
 * first correct code, and generates the recovery codes at that moment. A
 * half-finished enrolment therefore never locks the account out, and the
 * login challenge keeps using the phone OTP until confirmation succeeds.
 *
 * Every state change needs the account password, writes an AdminAuditLog
 * row, and revokes all other sessions: turning the second factor on or off
 * is exactly the moment when an old, possibly-stolen session must die.
 */
@Injectable()
export class AdminTotpService {
  private readonly logger = new Logger(AdminTotpService.name);

  constructor(private readonly prisma: PrismaService) {}

  private async staffUser(authorization?: string) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("An active administrator session is required.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { isActive: true, role: { in: ["ADMIN", "STAFF"] } },
      },
      select: { id: true, userId: true },
    });
    if (!session) throw new UnauthorizedException("An active administrator session is required.");
    const user = await this.prisma.user.findUnique({
      where: { id: session.userId },
      select: {
        id: true,
        email: true,
        normalizedEmail: true,
        name: true,
        role: true,
        isSuperAdmin: true,
        passwordHash: true,
        mfaSecret: true,
        mfaEnabled: true,
        mfaEnrolledAt: true,
        mfaRecoveryCodes: true,
      },
    });
    if (!user?.passwordHash) throw new UnauthorizedException("This account has no password to protect with two-step sign-in.");
    return { session, user };
  }

  private async audit(userId: string, action: string, metadata?: Record<string, string | number | boolean>) {
    await this.prisma.adminAuditLog
      .create({ data: { actorUserId: userId, action, targetType: "USER", targetId: userId, metadata } })
      .catch(() => undefined);
  }

  private async revokeOtherSessions(userId: string, keepSessionId: string) {
    await this.prisma.customerSession.updateMany({
      where: { userId, id: { not: keepSessionId }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  statusView(user: {
    mfaEnabled: boolean;
    mfaEnrolledAt: Date | null;
    mfaRecoveryCodes: string | null;
    mfaSecret: string | null;
  }): TotpStatusView {
    const remaining = parseRecoveryCodes(user.mfaRecoveryCodes).filter((entry) => !entry.usedAt).length;
    return {
      enrolled: Boolean(user.mfaEnabled && user.mfaEnrolledAt),
      enabled: Boolean(user.mfaEnabled && user.mfaSecret),
      enrolledAt: user.mfaEnrolledAt?.toISOString() ?? null,
      recoveryCodesRemaining: remaining,
    };
  }

  async status(authorization?: string): Promise<TotpStatusView> {
    const { user } = await this.staffUser(authorization);
    return this.statusView(user);
  }

  /** Start enrolment. Replaces any pending (unconfirmed) secret. */
  async begin(authorization: string | undefined, password: string) {
    if (!mfaCryptoAvailable()) {
      throw new BadRequestException(
        "Two-step sign-in cannot start on this server: MFA_ENCRYPTION_SECRET (or OTP_HASH_SECRET) is not set.",
      );
    }
    const { session, user } = await this.staffUser(authorization);
    if (!(await verifyPassword(password, user.passwordHash!))) {
      auditAuth(this.logger, "admin.totp.begin", "denied", { reason: "wrong-password", userId: user.id });
      throw new UnauthorizedException("The password is incorrect.");
    }
    const secret = generateTotpSecret();
    const label = user.email ?? user.normalizedEmail ?? user.id;
    if (user.mfaEnabled) {
      auditAuth(this.logger, "admin.totp.begin", "denied", { reason: "already-enabled", userId: user.id });
      throw new BadRequestException("Two-step sign-in is already on. Turn it off before starting a new enrolment.");
    }
    // A fresh enrolment replaces a pending secret only. An already-enabled
    // account must disable first, so a swapped-in secret can never silently
    // replace the one the owner confirmed.
    await this.prisma.user.update({
      where: { id: user.id },
      data: { mfaSecret: encryptTotpSecret(secret), mfaEnabled: false, mfaEnrolledAt: null },
    });
    await this.audit(user.id, "MFA_ENROL_BEGIN");
    auditAuth(this.logger, "admin.totp.begin", "success", { userId: user.id });
    void session;
    return {
      secret,
      otpauthUri: totpOtpAuthUri(secret, label),
      message: "Add this secret to your authenticator app, then confirm with the 6-digit code it shows.",
    };
  }

  /**
   * Confirm enrolment with the first code. On success the account gets its
   * recovery codes (shown once) and every other session is revoked.
   */
  async confirm(authorization: string | undefined, input: { password: string; code: string }) {
    if (!mfaCryptoAvailable()) {
      throw new BadRequestException("Two-step sign-in is not available on this server.");
    }
    const { session, user } = await this.staffUser(authorization);
    if (!(await verifyPassword(input.password, user.passwordHash!))) {
      auditAuth(this.logger, "admin.totp.confirm", "denied", { reason: "wrong-password", userId: user.id });
      throw new UnauthorizedException("The password is incorrect.");
    }
    if (!user.mfaSecret) {
      throw new BadRequestException("Start two-step sign-in setup first.");
    }
    let secret: string;
    try {
      secret = decryptTotpSecret(user.mfaSecret);
    } catch {
      auditAuth(this.logger, "admin.totp.confirm", "failure", { reason: "secret-unreadable", userId: user.id });
      throw new BadRequestException("The saved setup secret cannot be read. Start setup again.");
    }
    if (!verifyTotp(secret, input.code)) {
      auditAuth(this.logger, "admin.totp.confirm", "denied", { reason: "wrong-code", userId: user.id });
      throw new UnauthorizedException("That code does not match. Check the time on your phone and try again.");
    }
    const codes = generateRecoveryCodes(10);
    const entries = codes.map((code) => ({ hash: hashRecoveryCode(code), usedAt: null }));
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: {
          mfaEnabled: true,
          mfaEnrolledAt: now,
          mfaRecoveryCodes: serializeRecoveryCodes(entries),
        },
      }),
      this.prisma.adminAuditLog.create({
        data: { actorUserId: user.id, action: "MFA_ENROLLED", targetType: "USER", targetId: user.id },
      }),
    ]);
    await this.revokeOtherSessions(user.id, session.id);
    auditAuth(this.logger, "admin.totp.confirm", "success", { userId: user.id });
    return {
      recoveryCodes: codes,
      message: "Two-step sign-in is on. Save these recovery codes somewhere safe; each one works once.",
    };
  }

  /** Turn TOTP off. Needs the password and a current code or a recovery code. */
  async disable(authorization: string | undefined, input: { password: string; code: string }) {
    const { session, user } = await this.staffUser(authorization);
    if (!(await verifyPassword(input.password, user.passwordHash!))) {
      auditAuth(this.logger, "admin.totp.disable", "denied", { reason: "wrong-password", userId: user.id });
      throw new UnauthorizedException("The password is incorrect.");
    }
    if (!user.mfaEnabled || !user.mfaSecret) {
      throw new BadRequestException("Two-step sign-in is not on for this account.");
    }
    let secret: string;
    try {
      secret = decryptTotpSecret(user.mfaSecret);
    } catch {
      auditAuth(this.logger, "admin.totp.disable", "failure", { reason: "secret-unreadable", userId: user.id });
      throw new BadRequestException("The saved setup secret cannot be read. Ask the platform owner to reset it.");
    }
    const candidate = input.code.trim();
    const isRecovery = /^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/.test(candidate);
    if (isRecovery) {
      const entries = parseRecoveryCodes(user.mfaRecoveryCodes);
      const target = hashRecoveryCode(candidate);
      if (!entries.some((entry) => entry.hash === target && !entry.usedAt)) {
        auditAuth(this.logger, "admin.totp.disable", "denied", { reason: "wrong-recovery-code", userId: user.id });
        throw new UnauthorizedException("That recovery code is not valid.");
      }
    } else if (!verifyTotp(secret, candidate)) {
      auditAuth(this.logger, "admin.totp.disable", "denied", { reason: "wrong-code", userId: user.id });
      throw new UnauthorizedException("That code does not match. Two-step sign-in stays on.");
    }
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: { mfaSecret: null, mfaEnabled: false, mfaEnrolledAt: null, mfaRecoveryCodes: null },
      }),
      this.prisma.adminAuditLog.create({
        data: { actorUserId: user.id, action: "MFA_DISABLED", targetType: "USER", targetId: user.id },
      }),
    ]);
    await this.revokeOtherSessions(user.id, session.id);
    auditAuth(this.logger, "admin.totp.disable", "success", { userId: user.id });
    return { message: "Two-step sign-in is off. Your other sessions were signed out." };
  }

  /** Issue a fresh set of recovery codes (the old set stops working). */
  async regenerateRecoveryCodes(authorization: string | undefined, input: { password: string; code: string }) {
    const { session, user } = await this.staffUser(authorization);
    if (!(await verifyPassword(input.password, user.passwordHash!))) {
      throw new UnauthorizedException("The password is incorrect.");
    }
    if (!user.mfaEnabled || !user.mfaSecret) {
      throw new BadRequestException("Turn on two-step sign-in first.");
    }
    let secret: string;
    try {
      secret = decryptTotpSecret(user.mfaSecret);
    } catch {
      throw new BadRequestException("The saved setup secret cannot be read. Ask the platform owner to reset it.");
    }
    if (!verifyTotp(secret, input.code)) {
      auditAuth(this.logger, "admin.totp.recovery_regenerate", "denied", { reason: "wrong-code", userId: user.id });
      throw new UnauthorizedException("That code does not match.");
    }
    const codes = generateRecoveryCodes(10);
    const entries = codes.map((code) => ({ hash: hashRecoveryCode(code), usedAt: null }));
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { mfaRecoveryCodes: serializeRecoveryCodes(entries) } }),
      this.prisma.adminAuditLog.create({
        data: { actorUserId: user.id, action: "MFA_RECOVERY_REGENERATED", targetType: "USER", targetId: user.id },
      }),
    ]);
    await this.revokeOtherSessions(user.id, session.id);
    auditAuth(this.logger, "admin.totp.recovery_regenerate", "success", { userId: user.id });
    return {
      recoveryCodes: codes,
      message: "New recovery codes issued. The old codes no longer work.",
    };
  }
}
