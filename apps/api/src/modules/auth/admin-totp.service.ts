import { BadRequestException, ForbiddenException, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { auditAuth } from "./auth-audit";
import { verifyPassword } from "./password";
import { adminMfaPolicy, type AdminMfaPolicy } from "./admin-mfa-policy";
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
import {
  lockAdminSessionForWrite,
  lockUserSessionsForWrite,
  revokeSessionsLocked,
} from "../customers/customer-session";

export interface TotpStatusView {
  enrolled: boolean;
  enabled: boolean;
  enrolledAt: string | null;
  recoveryCodesRemaining: number;
  hasPassword: boolean;
  mfaMandatory: boolean;
  roleLabel: string;
  policyReason: string;
  canDisable: boolean;
}

/**
 * TOTP enrolment and lifecycle for ADMIN/STAFF accounts.
 *
 * Enrolment is two steps on purpose: `begin` stores an encrypted secret with
 * `mfaEnabled=false` and hands back the otpauth URI plus the plaintext
 * secret for manual entry; `confirm` only flips `mfaEnabled` after the
 * first correct code, and generates the recovery codes at that moment. A
 * half-finished enrolment therefore never locks the account out.
 *
 * Policy is enforced here as well as at login: mandatory accounts (Super
 * Admin, full-access Main Admin, Finance Admin, Security Admin) can never
 * turn TOTP off. Optional accounts can turn it off with the current password
 * (or a current code for Google-only accounts) plus a current code/recovery
 * code.
 *
 * Every state change needs re-authentication, writes an AdminAuditLog row,
 * sends an admin security notification, and revokes all other sessions.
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
        adminPermissions: { select: { permission: true } },
      },
    });
    if (!user) throw new UnauthorizedException("An active administrator session is required.");
    const permissions = user.adminPermissions?.map((row) => row.permission) ?? [];
    return { session, user, permissions };
  }

  private policyFor(user: { role: string; isSuperAdmin: boolean }, permissions: readonly string[]): AdminMfaPolicy {
    return adminMfaPolicy({ role: user.role, isSuperAdmin: user.isSuperAdmin, permissions });
  }

  private async reauth(
    user: { id: string; passwordHash: string | null },
    password: string | undefined,
    action: string,
  ): Promise<void> {
    // Passwordless (Google-only) admins prove ownership with the current
    // authenticator/recovery code requested by the caller. Accounts with a
    // password must present it again.
    if (!user.passwordHash) return;
    if (!password || !(await verifyPassword(password, user.passwordHash))) {
      auditAuth(this.logger, action, "denied", { reason: "wrong-password", userId: user.id });
      throw new UnauthorizedException("The password is incorrect.");
    }
  }

  private async audit(userId: string, action: string, metadata?: Record<string, string | number | boolean>) {
    await this.prisma.adminAuditLog
      .create({ data: { actorUserId: userId, action, targetType: "USER", targetId: userId, metadata } })
      .catch(() => undefined);
  }

  /** In-app security notification read by the admin team. Best-effort. */
  private async securityNotice(userId: string, action: string, title: string, message: string) {
    await this.prisma.adminNotification
      .create({
        data: {
          type: "ADMIN_SECURITY",
          title,
          message,
          targetType: "USER",
          targetId: userId,
          dedupeKey: `${action}:${userId}:${randomBytes(8).toString("hex")}`,
        },
      })
      .catch(() => undefined);
  }

  statusView(
    user: {
      mfaEnabled: boolean;
      mfaEnrolledAt: Date | null;
      mfaRecoveryCodes: string | null;
      mfaSecret: string | null;
      role?: string;
      isSuperAdmin?: boolean;
      passwordHash?: string | null;
    },
    policy?: AdminMfaPolicy,
  ): TotpStatusView {
    const remaining = parseRecoveryCodes(user.mfaRecoveryCodes).filter((entry) => !entry.usedAt).length;
    const resolved =
      policy ??
      adminMfaPolicy({ role: user.role, isSuperAdmin: user.isSuperAdmin, permissions: [] });
    return {
      enrolled: Boolean(user.mfaEnabled && user.mfaEnrolledAt),
      enabled: Boolean(user.mfaEnabled && user.mfaSecret),
      enrolledAt: user.mfaEnrolledAt?.toISOString() ?? null,
      recoveryCodesRemaining: remaining,
      hasPassword: Boolean(user.passwordHash),
      mfaMandatory: resolved.mandatory,
      roleLabel: resolved.roleLabel,
      policyReason: resolved.reason,
      canDisable: resolved.canDisable,
    };
  }

  async status(authorization?: string): Promise<TotpStatusView> {
    const { user, permissions } = await this.staffUser(authorization);
    return this.statusView(user, this.policyFor(user, permissions));
  }

  /** Start enrolment. Replaces any pending (unconfirmed) secret. */
  async begin(authorization: string | undefined, password?: string) {
    if (!mfaCryptoAvailable()) {
      throw new BadRequestException(
        "Two-step sign-in cannot start on this server: MFA_ENCRYPTION_SECRET (or OTP_HASH_SECRET) is not set.",
      );
    }
    const { session, user } = await this.staffUser(authorization);
    await this.reauth(user, password, "admin.totp.begin");
    const secret = generateTotpSecret();
    const label = user.email ?? user.normalizedEmail ?? user.id;
    if (user.mfaEnabled) {
      auditAuth(this.logger, "admin.totp.begin", "denied", { reason: "already-enabled", userId: user.id });
      throw new BadRequestException("Two-step sign-in is already on. Turn it off before starting a new enrolment.");
    }
    // A fresh enrolment replaces a pending secret only. An already-enabled
    // account must disable first, so a swapped-in secret can never silently
    // replace the one the owner confirmed.
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, session.id);
      await tx.user.update({
        where: { id: user.id },
        data: { mfaSecret: encryptTotpSecret(secret), mfaEnabled: false, mfaEnrolledAt: null },
      });
    });
    await this.audit(user.id, "MFA_ENROL_BEGIN");
    auditAuth(this.logger, "admin.totp.begin", "success", { userId: user.id });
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
  async confirm(authorization: string | undefined, input: { password?: string; code: string }) {
    if (!mfaCryptoAvailable()) {
      throw new BadRequestException("Two-step sign-in is not available on this server.");
    }
    const { session, user } = await this.staffUser(authorization);
    await this.reauth(user, input.password, "admin.totp.confirm");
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
    await this.prisma.$transaction(async (tx) => {
      await lockUserSessionsForWrite(tx, session.id, user.id);
      await lockAdminSessionForWrite(tx, session.id);
      await tx.user.update({
        where: { id: user.id },
        data: {
          mfaEnabled: true,
          mfaEnrolledAt: now,
          mfaRecoveryCodes: serializeRecoveryCodes(entries),
        },
      });
      await tx.adminAuditLog.create({
        data: { actorUserId: user.id, action: "MFA_ENROLLED", targetType: "USER", targetId: user.id },
      });
      await revokeSessionsLocked(tx, { userId: user.id, id: { not: session.id } });
    });
    await this.securityNotice(
      user.id,
      "MFA_ENROLLED",
      "Two-factor authentication turned on",
      "An authenticator app was added to your admin account. If this was not you, contact the Super Admin immediately.",
    );
    auditAuth(this.logger, "admin.totp.confirm", "success", { userId: user.id });
    return {
      recoveryCodes: codes,
      message: "Two-step sign-in is on. Save these recovery codes somewhere safe; each one works once.",
    };
  }

  /**
   * Turn TOTP off. Blocked by policy for mandatory accounts. Otherwise needs
   * the password (when the account has one) and a current code or recovery code.
   */
  async disable(authorization: string | undefined, input: { password?: string; code: string }) {
    const { session, user, permissions } = await this.staffUser(authorization);
    const policy = this.policyFor(user, permissions);
    if (policy.mandatory || !policy.canDisable) {
      auditAuth(this.logger, "admin.totp.disable", "denied", { reason: "policy-mandatory", userId: user.id });
      throw new ForbiddenException(
        `${policy.roleLabel} accounts must keep two-factor authentication on. ${policy.reason}`,
      );
    }
    await this.reauth(user, input.password, "admin.totp.disable");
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
    await this.prisma.$transaction(async (tx) => {
      await lockUserSessionsForWrite(tx, session.id, user.id);
      await lockAdminSessionForWrite(tx, session.id);
      await tx.user.update({
        where: { id: user.id },
        data: { mfaSecret: null, mfaEnabled: false, mfaEnrolledAt: null, mfaRecoveryCodes: null },
      });
      await tx.adminAuditLog.create({
        data: { actorUserId: user.id, action: "MFA_DISABLED", targetType: "USER", targetId: user.id },
      });
      await revokeSessionsLocked(tx, { userId: user.id, id: { not: session.id } });
    });
    await this.securityNotice(
      user.id,
      "MFA_DISABLED",
      "Two-factor authentication turned off",
      "Two-factor authentication was turned off for your admin account. Sign-in now uses your password alone. If this was not you, contact the Super Admin immediately.",
    );
    auditAuth(this.logger, "admin.totp.disable", "success", { userId: user.id });
    return { message: "Two-step sign-in is off. Your other sessions were signed out." };
  }

  /** Issue a fresh set of recovery codes (the old set stops working). */
  async regenerateRecoveryCodes(authorization: string | undefined, input: { password?: string; code: string }) {
    const { session, user } = await this.staffUser(authorization);
    await this.reauth(user, input.password, "admin.totp.recovery_regenerate");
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
    await this.prisma.$transaction(async (tx) => {
      await lockUserSessionsForWrite(tx, session.id, user.id);
      await lockAdminSessionForWrite(tx, session.id);
      await tx.user.update({ where: { id: user.id }, data: { mfaRecoveryCodes: serializeRecoveryCodes(entries) } });
      await tx.adminAuditLog.create({
        data: { actorUserId: user.id, action: "MFA_RECOVERY_REGENERATED", targetType: "USER", targetId: user.id },
      });
      await revokeSessionsLocked(tx, { userId: user.id, id: { not: session.id } });
    });
    await this.securityNotice(
      user.id,
      "MFA_RECOVERY_REGENERATED",
      "Recovery codes replaced",
      "New two-factor recovery codes were issued for your admin account. The previous codes no longer work.",
    );
    auditAuth(this.logger, "admin.totp.recovery_regenerate", "success", { userId: user.id });
    return {
      recoveryCodes: codes,
      message: "New recovery codes issued. The old codes no longer work.",
    };
  }
}
