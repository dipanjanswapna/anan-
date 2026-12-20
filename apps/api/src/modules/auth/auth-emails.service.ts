import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../database/prisma.service";
import { EmailDeliveryService } from "../outbox/email-delivery.service";

const PASSWORD_RESET_TTL_MINUTES = 30;

/**
 * Security notification and account-recovery emails for customer accounts.
 * Every method is best-effort: a provider outage is logged without exposing
 * the recipient, token or link, and never blocks the account action itself.
 */
@Injectable()
export class AuthEmailsService {
  private readonly logger = new Logger(AuthEmailsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly email: EmailDeliveryService,
  ) {}

  private webBase(): string {
    const raw =
      this.config.get<string>("ANAN_PUBLIC_WEB_URL") ??
      this.config.get<string>("NEXT_PUBLIC_SITE_URL") ??
      process.env.ANAN_PUBLIC_WEB_URL ??
      "http://localhost:3000";
    return raw.replace(/\/$/, "");
  }

  private async send(to: string | null | undefined, subject: string, text: string, action: string): Promise<boolean> {
    if (!to?.trim()) return false;
    if (!this.email.isConfigured()) {
      this.logger.warn(`Security email skipped (${action}): email provider is not configured.`);
      return false;
    }
    try {
      await this.email.send(to.trim(), subject, text);
      return true;
    } catch {
      this.logger.warn(`Security email delivery failed (${action}).`);
      return false;
    }
  }

  private async sendToUser(userId: string, subject: string, text: string, action: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, isActive: true },
    });
    if (!user?.isActive) return false;
    return this.send(user.email, subject, text, action);
  }

  async sendPasswordReset(
    user: { id: string; email: string | null },
    rawToken: string,
  ): Promise<boolean> {
    const link = `${this.webBase()}/reset-password?token=${encodeURIComponent(rawToken)}`;
    const text = [
      "Hello,",
      "",
      "We received a request to reset your ANAN account password.",
      "",
      "If you made this request, use the secure password reset link below.",
      link,
      "",
      `This link expires in ${PASSWORD_RESET_TTL_MINUTES} minutes and can only be used once.`,
      "",
      "If you did not request this change, you can safely ignore this email. Your current password will remain unchanged.",
      "",
      "ANAN Security Team",
    ].join("\n");
    return this.send(user.email, "Reset your ANAN account password", text, "password.reset");
  }

  async sendWelcome(user: { id: string; email: string | null }): Promise<boolean> {
    const text = [
      "Hello,",
      "",
      "Welcome to ANAN. Your account is ready.",
      "",
      "We sent a separate verification link to this address. Open it to verify your email for account security and recovery.",
      "",
      "ANAN Security Team",
    ].join("\n");
    return this.send(user.email, "Welcome to ANAN", text, "welcome");
  }

  async sendEmailVerified(userId: string): Promise<boolean> {
    const text = [
      "Hello,",
      "",
      "Your email address is now verified for your ANAN account.",
      "",
      "If you did not make this change, contact ANAN Support immediately.",
      "",
      "ANAN Security Team",
    ].join("\n");
    return this.sendToUser(userId, "Your ANAN email address is verified", text, "email.verified");
  }

  async sendPasswordCreated(userId: string): Promise<boolean> {
    const text = [
      "Hello,",
      "",
      "A password was added to your ANAN account, so you can now sign in with your email address and password as well as Google.",
      "",
      "If you did not make this change, contact ANAN Support immediately and secure your email account.",
      "",
      "ANAN Security Team",
    ].join("\n");
    return this.sendToUser(userId, "Your ANAN password was created", text, "password.created");
  }

  async sendPasswordChanged(userId: string): Promise<boolean> {
    const text = [
      "Hello,",
      "",
      "Your ANAN account password was successfully changed.",
      "",
      "For your security, your existing login sessions have been signed out.",
      "",
      "If you did not make this change, contact ANAN Support immediately and secure your email account.",
      "",
      "ANAN Security Team",
    ].join("\n");
    return this.sendToUser(userId, "Your ANAN password was changed", text, "password.changed");
  }

  async sendLoginAlert(userId: string, input: { ip?: string | null; userAgent?: string | null; method: string }): Promise<boolean> {
    const text = [
      "Hello,",
      "",
      "Your ANAN account was just signed in to.",
      "",
      `Method: ${input.method}`,
      `Time: ${new Date().toISOString()}`,
      ...(input.ip ? [`IP address: ${input.ip}`] : []),
      ...(input.userAgent ? [`Device: ${input.userAgent}`] : []),
      "",
      "If this was you, no action is needed. If you do not recognise this sign-in, reset your password and contact ANAN Support.",
      "",
      "ANAN Security Team",
    ].join("\n");
    return this.sendToUser(userId, "New sign-in to your ANAN account", text, "login.alert");
  }

  async sendTwoFactorChanged(userId: string, enabled: boolean): Promise<boolean> {
    const subject = enabled ? "Two-factor authentication turned on" : "Two-factor authentication turned off";
    const text = [
      "Hello,",
      "",
      enabled
        ? "Two-factor authentication was turned on for your ANAN account using an authenticator app."
        : "Two-factor authentication was turned off for your ANAN account. Sign-in now uses your password alone.",
      "",
      enabled
        ? "Keep your recovery codes safe. If you did not make this change, reset your password and contact ANAN Support."
        : "If you did not make this change, reset your password and contact ANAN Support immediately.",
      "",
      "ANAN Security Team",
    ].join("\n");
    return this.sendToUser(userId, subject, text, enabled ? "2fa.enabled" : "2fa.disabled");
  }

  async sendTwoFactorRecoveryRegenerated(userId: string): Promise<boolean> {
    const text = [
      "Hello,",
      "",
      "New two-factor recovery codes were issued for your ANAN account. The previous codes no longer work.",
      "",
      "If you did not make this change, reset your password and contact ANAN Support immediately.",
      "",
      "ANAN Security Team",
    ].join("\n");
    return this.sendToUser(userId, "Your ANAN recovery codes were replaced", text, "2fa.recovery_regenerated");
  }

  async sendGoogleLinked(userId: string): Promise<boolean> {
    const text = [
      "Hello,",
      "",
      "A Google account was linked to your ANAN account. You can now sign in with Google as well as your password.",
      "",
      "If you did not make this change, contact ANAN Support immediately and secure your email account.",
      "",
      "ANAN Security Team",
    ].join("\n");
    return this.sendToUser(userId, "A Google account was linked to your ANAN account", text, "google.linked");
  }

  async sendGoogleUnlinked(userId: string): Promise<boolean> {
    const text = [
      "Hello,",
      "",
      "Google sign-in was removed from your ANAN account.",
      "",
      "If you did not make this change, contact ANAN Support immediately and secure your email account.",
      "",
      "ANAN Security Team",
    ].join("\n");
    return this.sendToUser(userId, "Google sign-in removed from your ANAN account", text, "google.unlinked");
  }

  async sendEmailChanged(oldEmail: string | null | undefined, newEmail: string): Promise<boolean> {
    if (!oldEmail || oldEmail.trim().toLowerCase() === newEmail.trim().toLowerCase()) return false;
    const text = [
      "Hello,",
      "",
      "The email address on your ANAN account was changed.",
      "",
      `New email address: ${newEmail}`,
      "",
      "We sent a verification link to the new address. If you did not make this change, contact ANAN Support immediately and secure your email account.",
      "",
      "ANAN Security Team",
    ].join("\n");
    return this.send(oldEmail, "Your ANAN account email address was changed", text, "email.changed");
  }
}
