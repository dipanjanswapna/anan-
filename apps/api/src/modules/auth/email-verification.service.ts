import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { EmailDeliveryService } from "../outbox/email-delivery.service";
import { auditAuth } from "./auth-audit";
import { maskIdentifier, normalizeEmail } from "./identity";
import { AuthEmailsService } from "./auth-emails.service";

const TOKEN_TTL_MS = 60 * 60 * 1000; // one hour, like the password-reset code window style

/**
 * Email ownership proof for an account that already has a password session.
 *
 * `requestForUser` mints a signed token (`userId.emailHash.expiry.nonce.signature`,
 * HMAC-SHA256 under `OTP_HASH_SECRET`), stores only its SHA-256 hash in
 * `EmailVerificationToken`, and emails a link to `/account/security?emailToken=…`.
 * `verifyToken` re-checks the signature in constant time, spends the row
 * atomically (`updateMany` where unused), and sets `User.emailVerifiedAt`.
 *
 * Fail-closed like the OTP path: when the mail provider is not configured the
 * request throws 503 instead of pretending a link went out. In mock mode
 * (`EMAIL_PROVIDER=mock`, non-production) the message stays in memory for tests.
 */
@Injectable()
export class EmailVerificationService {
  private readonly logger = new Logger(EmailVerificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly email: EmailDeliveryService,
    @Optional() private readonly authEmails?: AuthEmailsService,
  ) {}

  private secret(): string {
    return this.config.get<string>("OTP_HASH_SECRET") ?? process.env.OTP_HASH_SECRET ?? "";
  }

  private webBase(): string {
    const raw =
      this.config.get<string>("ANAN_PUBLIC_WEB_URL") ??
      this.config.get<string>("NEXT_PUBLIC_SITE_URL") ??
      process.env.ANAN_PUBLIC_WEB_URL ??
      "http://localhost:3000";
    return raw.replace(/\/$/, "");
  }

  private sign(payload: string): string {
    return createHmac("sha256", this.secret()).update(payload).digest("base64url");
  }

  private hashToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  private emailHash(email: string): string {
    return createHash("sha256").update(email).digest("hex").slice(0, 32);
  }

  async requestForUser(userId: string): Promise<{ sent: boolean; message: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, normalizedEmail: true, emailVerifiedAt: true, isActive: true },
    });
    if (!user?.isActive) throw new UnauthorizedException("Your session has expired. Please sign in again.");
    if (!user.email) {
      throw new BadRequestException("Add an email address to your account first.");
    }
    if (user.emailVerifiedAt) {
      return { sent: false, message: "This email address is already verified." };
    }
    if (!this.secret()) {
      throw new ServiceUnavailableException("Email verification is not available yet. Please try again later.");
    }
    if (!this.email.isConfigured()) {
      throw new ServiceUnavailableException("Email verification is not configured yet. Please try again later.");
    }
    const email = normalizeEmail(user.normalizedEmail ?? user.email ?? "");
    const expiresAtMs = Date.now() + TOKEN_TTL_MS;
    const nonce = randomUUID();
    const payload = `${user.id}.${this.emailHash(email)}.${expiresAtMs}.${nonce}`;
    const token = `${payload}.${this.sign(payload)}`;
    await this.prisma.emailVerificationToken.create({
      data: { userId: user.id, email, tokenHash: this.hashToken(token), expiresAt: new Date(expiresAtMs) },
    });
    const link = `${this.webBase()}/verify-email?token=${encodeURIComponent(token)}`;
    const subject = "Verify your ANAN email address";
    const text = [
      "Hello,",
      "",
      "Use the link below to confirm that this email address belongs to your ANAN account.",
      "The link works for one hour and can be used once.",
      "",
      link,
      "",
      "If you did not ask for this, ignore this email. Nothing changes without the link.",
      "",
      "— ANAN",
    ].join("\n");
    try {
      await this.email.send(email, subject, text);
    } catch (error) {
      auditAuth(this.logger, "email.verify.request", "failure", { reason: "delivery-failed", userId: user.id });
      throw error instanceof ServiceUnavailableException
        ? error
        : new ServiceUnavailableException("We could not send the verification email. Please try again later.");
    }
    auditAuth(this.logger, "email.verify.request", "success", { userId: user.id, identifier: maskIdentifier(email) });
    await this.prisma.authIdentityLog
      .create({ data: { userId: user.id, action: "EMAIL_VERIFICATION_REQUESTED", outcome: "success", identifier: maskIdentifier(email) } })
      .catch(() => undefined);
    return { sent: true, message: "We sent a verification link to your email address. It works for one hour." };
  }

  async verifyToken(token: string): Promise<{ user: { id: string; email: string | null; emailVerified: boolean }; message: string }> {
    const raw = (token ?? "").trim();
    const parts = raw.split(".");
    if (parts.length !== 5) throw new BadRequestException("This verification link is invalid or has expired.");
    const [userId, emailDigest, expiresAtRaw, nonce, signature] = parts;
    const expiresAtMs = Number(expiresAtRaw);
    if (!userId || !nonce || !Number.isFinite(expiresAtMs)) {
      throw new BadRequestException("This verification link is invalid or has expired.");
    }
    if (Date.now() > expiresAtMs) throw new BadRequestException("This verification link has expired. Ask for a new one.");
    const expected = this.sign(`${userId}.${emailDigest}.${expiresAtRaw}.${nonce}`);
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new BadRequestException("This verification link is invalid or has expired.");
    }
    const row = await this.prisma.emailVerificationToken.findUnique({
      where: { tokenHash: this.hashToken(raw) },
      select: { id: true, userId: true, email: true, usedAt: true, expiresAt: true },
    });
    if (!row || row.usedAt || row.expiresAt.getTime() < Date.now() || row.userId !== userId) {
      throw new BadRequestException("This verification link is invalid, expired, or already used.");
    }
    if (this.emailHash(row.email) !== emailDigest) {
      throw new BadRequestException("This verification link no longer matches your saved email address.");
    }
    const user = await this.prisma.user.findUnique({
      where: { id: row.userId },
      select: { id: true, email: true, normalizedEmail: true, isActive: true },
    });
    if (!user?.isActive) throw new UnauthorizedException("Your session has expired. Please sign in again.");
    if ((user.normalizedEmail ?? user.email) !== row.email) {
      throw new BadRequestException("This verification link no longer matches your saved email address.");
    }
    const spent = await this.prisma.emailVerificationToken.updateMany({
      where: { tokenHash: this.hashToken(raw), usedAt: null },
      data: { usedAt: new Date() },
    });
    if (spent.count !== 1) throw new BadRequestException("This verification link has already been used.");
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: { emailVerifiedAt: new Date() },
      select: { id: true, email: true, emailVerifiedAt: true },
    });
    auditAuth(this.logger, "email.verify", "success", { userId: user.id, identifier: maskIdentifier(row.email) });
    await this.authEmails?.sendEmailVerified(user.id);
    await this.prisma.authIdentityLog
      .create({ data: { userId: user.id, action: "EMAIL_VERIFIED", outcome: "success", identifier: maskIdentifier(row.email) } })
      .catch(() => undefined);
    return {
      user: { id: updated.id, email: updated.email, emailVerified: Boolean(updated.emailVerifiedAt) },
      message: "Your email address is verified.",
    };
  }
}
