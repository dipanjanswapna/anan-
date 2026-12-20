import { BadRequestException, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { auditAuth } from "./auth-audit";
import { verifyPassword } from "./password";
import { decryptTotpSecret, mfaCryptoAvailable, verifyTotp, hashRecoveryCode, parseRecoveryCodes, serializeRecoveryCodes } from "./mfa";

const STEP_UP_TTL_MS = 10 * 60 * 1000; // 10 minutes

function secret(): string {
  const s = process.env.OTP_HASH_SECRET || process.env.MFA_ENCRYPTION_SECRET;
  if (!s || s.length < 16) throw new Error("step-up secret not configured");
  return s;
}

function b64u(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64u(s: string): Buffer {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

@Injectable()
export class AdminStepUpService {
  private readonly logger = new Logger(AdminStepUpService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Resolve the signed-in admin/staff user + session. */
  private async staffSession(authorization?: string) {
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
        passwordHash: true,
        mfaSecret: true,
        mfaEnabled: true,
        mfaRecoveryCodes: true,
      },
    });
    if (!user) throw new UnauthorizedException("An active administrator session is required.");
    return { session, user };
  }

  /**
   * Re-authenticate the admin (password for password accounts, TOTP/recovery
   * code for Google-only accounts) and issue a short-lived step-up token.
   */
  async begin(
    authorization: string | undefined,
    input: { password?: string; code?: string },
  ): Promise<{ stepUpToken: string; expiresAt: string }> {
    const { session, user } = await this.staffSession(authorization);

    let reauthOk = false;
    if (user.passwordHash) {
      if (input.password && (await verifyPassword(input.password, user.passwordHash))) {
        reauthOk = true;
      }
    } else {
      // Google-only account: prove with a current TOTP or recovery code.
      if (user.mfaEnabled && user.mfaSecret && input.code) {
        const candidate = input.code.trim();
        const isRecovery = /^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/.test(candidate);
        if (isRecovery) {
          const entries = parseRecoveryCodes(user.mfaRecoveryCodes);
          const target = hashRecoveryCode(candidate);
          const index = entries.findIndex((e) => e.hash === target && !e.usedAt);
          if (index >= 0) {
            // Spend the recovery code so it cannot be reused for step-up.
            const now = new Date();
            entries[index] = { ...entries[index], usedAt: now };
            const updated = await this.prisma.user.updateMany({
              where: { id: user.id, mfaRecoveryCodes: user.mfaRecoveryCodes },
              data: { mfaRecoveryCodes: serializeRecoveryCodes(entries) },
            });
            if (updated.count === 1) reauthOk = true;
          }
        } else if (mfaCryptoAvailable()) {
          try {
            const secret = decryptTotpSecret(user.mfaSecret);
            if (verifyTotp(secret, candidate)) reauthOk = true;
          } catch {
            reauthOk = false;
          }
        }
      }
    }

    if (!reauthOk) {
      auditAuth(this.logger, "admin.stepup.begin", "denied", { reason: "reauth-failed", userId: user.id });
      throw new UnauthorizedException("Re-authentication failed. Enter your password or current two-factor code.");
    }

    const issuedAt = Date.now();
    const expiresAt = issuedAt + STEP_UP_TTL_MS;
    const payload = `${user.id}:${issuedAt}:${expiresAt}`;
    const sig = createHmac("sha256", secret()).update(payload).digest();
    const token = `${b64u(Buffer.from(payload))}.${b64u(sig)}`;

    auditAuth(this.logger, "admin.stepup.begin", "success", { userId: user.id });
    await this.prisma.adminAuditLog
      .create({ data: { actorUserId: user.id, action: "STEP_UP_GRANTED", targetType: "USER", targetId: user.id } })
      .catch(() => undefined);

    return { stepUpToken: token, expiresAt: new Date(expiresAt).toISOString() };
  }

  async verifyAsync(authorization: string | undefined, stepUpToken: string | undefined): Promise<string> {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match || !stepUpToken) throw new UnauthorizedException("A step-up token is required for this action.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { isActive: true, role: { in: ["ADMIN", "STAFF"] } },
      },
      select: { userId: true },
    });
    if (!session) throw new UnauthorizedException("An active administrator session is required.");

    const parts = stepUpToken.split(".");
    if (parts.length !== 2) throw new UnauthorizedException("Invalid step-up token.");
    let payload: string;
    let sig: Buffer;
    try {
      payload = fromB64u(parts[0]).toString("utf8");
      sig = fromB64u(parts[1]);
    } catch {
      throw new UnauthorizedException("Invalid step-up token.");
    }
    const expectedSig = createHmac("sha256", secret()).update(payload).digest();
    if (sig.length !== expectedSig.length || !timingSafeEqual(sig, expectedSig)) {
      throw new UnauthorizedException("Invalid step-up token.");
    }
    const [userId, issuedAtStr, expiresAtStr] = payload.split(":");
    if (userId !== session.userId) throw new UnauthorizedException("Step-up token does not match this session.");
    const expiresAt = Number(expiresAtStr);
    if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) {
      throw new UnauthorizedException("Step-up token has expired. Re-authenticate and try again.");
    }
    // issuedAt sanity
    const issuedAt = Number(issuedAtStr);
    if (!Number.isFinite(issuedAt) || issuedAt > Date.now()) {
      throw new UnauthorizedException("Invalid step-up token.");
    }
    return userId;
  }
}
